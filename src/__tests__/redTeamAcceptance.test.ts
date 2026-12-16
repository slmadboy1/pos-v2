import http from 'http';
import express from 'express';
import { afterAll, describe, expect, it } from 'vitest';
import { buildDefaultChartOfAccounts, buildDefaultFiscalPeriod } from '../erp/accountingEngine';
import { runErpIntegrityCheck } from '../erp/integrityChecker';
import { makeStockBalanceId } from '../erp/stockLedgerEngine';
import { getDefaultWarehouseId } from '../erp/warehouseEngine';
import {
  hashSecretScrypt,
  issueOverrideToken,
  rolePermitsAction,
  userHasBranchAccess,
  verifyOverrideTokenClaims,
} from '../server/erpAuth';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import { FabricItem, SaleTransaction } from '../types';

const SIGNING_SECRET = 'red_team_round2_signing_secret_minimum_32_bytes_ok';

function makeFabric(overrides: Partial<FabricItem> = {}): FabricItem {
  return {
    id: 'fab_silk_1',
    code: 'SLK-01',
    barcode: '8900009998881',
    name: 'Pure Silk Brocade',
    category: 'Silk',
    weave: 'Jacquard',
    color: 'Ivory',
    colorHex: '#f8fafc',
    widthInches: 44,
    gsm: 180,
    rollId: 'R-01',
    batchNumber: 'B-01',
    unit: 'meters',
    stockByLocation: { loc_main: 100, loc_branch_2: 50 },
    costPrice: 1000,
    retailPrice: 2000,
    wholesalePrice: 1600,
    minWholesaleQty: 10,
    taxRatePercent: 0,
    hsnCode: '5007',
    featuredImage: '',
    description: 'Fine silk',
    ...overrides,
  };
}

function makeSale(overrides: Partial<SaleTransaction> = {}): SaleTransaction {
  return {
    id: 'sale_orig_1',
    invoiceNumber: 'INV-RT-001',
    date: '2026-11-15T10:00:00.000Z',
    locationId: 'loc_main',
    customerId: 'cust_alice',
    customerName: 'Alice',
    cashierId: 'usr_cashier',
    cashierName: 'POS Cashier',
    items: [
      {
        fabric: makeFabric(),
        selectedVariantId: 'base',
        quantity: 5,
        unitPrice: 2000,
        discountPercent: 0,
        taxRatePercent: 0,
        costAtSale: 1000,
        subtotal: 10000,
        taxAmount: 0,
        lineTotal: 10000,
      } as any,
    ],
    subtotal: 10000,
    discountTotal: 0,
    taxTotal: 0,
    grandTotal: 10000,
    paymentMode: 'cash',
    amountPaid: 10000,
    changeDue: 0,
    status: 'completed',
    returnStatus: 'none',
    ...overrides,
  } as unknown as SaleTransaction;
}

async function createHarness(opts: {
  provider: 'mysql' | 'firestore';
  mysql?: AcidSqlCluster;
  firestore?: AcidFirestoreCluster;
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
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral HTTP server');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function postJson(routePath: string, body: any, headers: Record<string, string> = {}) {
    const res = await fetch(`${baseUrl}${routePath}`, {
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

function seedSqlFixture() {
  const cluster = new AcidSqlCluster();
  const adminCred = hashSecretScrypt('admin_pass_123');
  const mgrPwd = hashSecretScrypt('mgr_pass_123', adminCred.salt);
  const mgrPin = hashSecretScrypt('7788', adminCred.salt);
  const mgr2Pwd = hashSecretScrypt('mgr2_pass_123', adminCred.salt);
  const mgr2Pin = hashSecretScrypt('6655', adminCred.salt);
  const cashCred = hashSecretScrypt('cash_pass_123');
  const accCred = hashSecretScrypt('acc_pass_123');

  cluster.seedTable('staff_users', [
    { id: 'usr_admin', name: 'Super Admin', username: 'admin', role: 'super_admin', assignedLocationId: 'all', active: 1 },
    { id: 'usr_mgr', name: 'Branch A Manager', username: 'mgr_a', role: 'store_manager', assignedLocationId: 'loc_main', active: 1 },
    { id: 'usr_mgr_b', name: 'Branch B Manager', username: 'mgr_b', role: 'store_manager', assignedLocationId: 'loc_branch_2', active: 1 },
    { id: 'usr_cashier', name: 'POS Cashier', username: 'cashier1', role: 'cashier', assignedLocationId: 'loc_main', active: 1 },
    { id: 'usr_acct', name: 'Accountant', username: 'acct1', role: 'accountant', assignedLocationId: 'all', active: 1 },
  ]);
  cluster.seedTable('staff_credentials_private', [
    { staffId: 'usr_admin', username: 'admin', passwordHash: adminCred.hash, pinHash: '', credentialSalt: adminCred.salt },
    { staffId: 'usr_mgr', username: 'mgr_a', passwordHash: mgrPwd.hash, pinHash: mgrPin.hash, credentialSalt: adminCred.salt },
    { staffId: 'usr_mgr_b', username: 'mgr_b', passwordHash: mgr2Pwd.hash, pinHash: mgr2Pin.hash, credentialSalt: adminCred.salt },
    { staffId: 'usr_cashier', username: 'cashier1', passwordHash: cashCred.hash, pinHash: '', credentialSalt: cashCred.salt },
    { staffId: 'usr_acct', username: 'acct1', passwordHash: accCred.hash, pinHash: '', credentialSalt: accCred.salt },
  ]);
  cluster.seedTable('store_settings', [
    { id: 'store_main', featureModules: JSON.stringify({ negativeStockAllowed: false }) },
  ]);
  cluster.seedTable('fiscal_periods', [buildDefaultFiscalPeriod('2026-11-15')]);
  const fab = makeFabric();
  cluster.seedTable('fabrics', [fab]);
  const whMain = getDefaultWarehouseId('loc_main', 'showroom');
  const whRetMain = getDefaultWarehouseId('loc_main', 'returns');
  const whRetB2 = getDefaultWarehouseId('loc_branch_2', 'returns');
  cluster.seedTable('stock_balances', [
    {
      id: makeStockBalanceId(fab.id, 'base', whMain),
      fabricId: fab.id,
      variantId: 'base',
      branchId: 'loc_main',
      warehouseLocationId: whMain,
      onHandQty: 100,
      reservedQty: 0,
      inTransitQty: 0,
      availableQty: 100,
      avgUnitCost: 1000,
      totalValuation: 100000,
      updatedAt: '2026-11-15T00:00:00.000Z',
    },
    {
      id: makeStockBalanceId(fab.id, 'base', whRetMain),
      fabricId: fab.id,
      variantId: 'base',
      branchId: 'loc_main',
      warehouseLocationId: whRetMain,
      onHandQty: 0,
      reservedQty: 0,
      inTransitQty: 0,
      availableQty: 0,
      avgUnitCost: 1000,
      totalValuation: 0,
      updatedAt: '2026-11-15T00:00:00.000Z',
    },
    {
      id: makeStockBalanceId(fab.id, 'base', whRetB2),
      fabricId: fab.id,
      variantId: 'base',
      branchId: 'loc_branch_2',
      warehouseLocationId: whRetB2,
      onHandQty: 0,
      reservedQty: 0,
      inTransitQty: 0,
      availableQty: 0,
      avgUnitCost: 1000,
      totalValuation: 0,
      updatedAt: '2026-11-15T00:00:00.000Z',
    },
  ]);
  const origSale = makeSale();
  const voidSale = makeSale({ id: 'sale_void_1', invoiceNumber: 'INV-VOID-1', status: 'voided' as any, returnStatus: 'voided' as any });
  cluster.seedTable('sales', [origSale, voidSale]);
  cluster.seedTable('customers', [
    { id: 'cust_alice', name: 'Alice', outstandingBalance: 10000 },
    { id: 'cust_bob', name: 'Bob', outstandingBalance: 5000 },
  ]);
  cluster.seedTable('customer_credit_accounts', [
    { customerId: 'cust_alice', totalPaymentsReceived: 0, outstandingBalance: 10000 },
  ]);
  cluster.seedTable('suppliers', [
    { id: 'sup_alpha', name: 'Alpha Mills', paidAmount: 0, outstandingPayable: 20000 },
    { id: 'sup_beta', name: 'Beta Looms', paidAmount: 0, outstandingPayable: 15000 },
  ]);
  cluster.seedTable('supplier_invoices', [
    {
      id: 'sinv_alpha_1',
      invoiceNumber: 'SI-A1',
      supplierId: 'sup_alpha',
      locationId: 'loc_main',
      grandTotal: 20000,
      paidAmount: 0,
      balanceDue: 20000,
      status: 'posted',
      lines: '[]',
    },
    {
      id: 'sinv_beta_1',
      invoiceNumber: 'SI-B1',
      supplierId: 'sup_beta',
      locationId: 'loc_main',
      grandTotal: 15000,
      paidAmount: 0,
      balanceDue: 15000,
      status: 'posted',
      lines: '[]',
    },
    {
      id: 'sinv_alpha_b2',
      invoiceNumber: 'SI-A2-B2',
      supplierId: 'sup_alpha',
      locationId: 'loc_branch_2',
      grandTotal: 12000,
      paidAmount: 0,
      balanceDue: 12000,
      status: 'posted',
      lines: '[]',
    },
  ]);
  cluster.seedTable('bank_accounts', [
    { id: 'bank_a', bankName: 'HBL Main', accountNumber: '1111', locationId: 'loc_main', currentBalance: 100000 },
    { id: 'bank_b', bankName: 'HBL Branch B', accountNumber: '2222', locationId: 'loc_branch_2', currentBalance: 100000 },
  ]);
  cluster.seedTable('pos_shifts', [
    { id: 'shift_a', locationId: 'loc_main', status: 'open', cashRefunds: 0, cashExpenses: 0, nonSaleCashIn: 0, expectedCashAtClose: 20000 },
  ]);
  cluster.seedTable('cheques', [
    {
      id: 'chq_a1',
      chequeNumber: 'CHQ-1001',
      type: 'received',
      partyId: 'cust_alice',
      partyName: 'Alice',
      locationId: 'loc_main',
      amount: 5000,
      status: 'pending',
    },
    {
      id: 'chq_b1',
      chequeNumber: 'CHQ-2001',
      type: 'received',
      partyId: 'cust_bob',
      partyName: 'Bob',
      locationId: 'loc_branch_2',
      amount: 8000,
      status: 'pending',
    },
  ]);
  return cluster;
}

async function seedFirestoreFixture() {
  const cluster = new AcidFirestoreCluster();
  await upsertFirestoreStaffWithCredentials({
    db: cluster.db,
    staffUser: { id: 'usr_admin', name: 'Super Admin', username: 'admin', role: 'super_admin', assignedLocationId: 'all', active: true },
    password: 'admin_pass_123',
  });
  await upsertFirestoreStaffWithCredentials({
    db: cluster.db,
    staffUser: { id: 'usr_mgr', name: 'Branch A Manager', username: 'mgr_a', role: 'store_manager', assignedLocationId: 'loc_main', active: true },
    password: 'mgr_pass_123',
    pin: '7788',
  });
  await upsertFirestoreStaffWithCredentials({
    db: cluster.db,
    staffUser: { id: 'usr_mgr_b', name: 'Branch B Manager', username: 'mgr_b', role: 'store_manager', assignedLocationId: 'loc_branch_2', active: true },
    password: 'mgr2_pass_123',
    pin: '6655',
  });
  await upsertFirestoreStaffWithCredentials({
    db: cluster.db,
    staffUser: { id: 'usr_cashier', name: 'POS Cashier', username: 'cashier1', role: 'cashier', assignedLocationId: 'loc_main', active: true },
    password: 'cash_pass_123',
  });

  cluster.seedDoc('storeSettings', 'global_config', { id: 'global_config', featureModules: { negativeStockAllowed: false } });
  const fp = buildDefaultFiscalPeriod('2026-11-15');
  cluster.seedDoc('fiscalPeriods', fp.id, fp);

  const fab = makeFabric();
  cluster.seedDoc('fabrics', fab.id, fab);
  const whMain = getDefaultWarehouseId('loc_main', 'showroom');
  const whRetMain = getDefaultWarehouseId('loc_main', 'returns');
  cluster.seedDoc('stockBalances', makeStockBalanceId(fab.id, 'base', whMain), {
    id: makeStockBalanceId(fab.id, 'base', whMain),
    fabricId: fab.id,
    variantId: 'base',
    branchId: 'loc_main',
    warehouseLocationId: whMain,
    onHandQty: 100,
    reservedQty: 0,
    inTransitQty: 0,
    availableQty: 100,
    avgUnitCost: 1000,
    totalValuation: 100000,
    updatedAt: '2026-11-15T00:00:00.000Z',
  });
  cluster.seedDoc('stockBalances', makeStockBalanceId(fab.id, 'base', whRetMain), {
    id: makeStockBalanceId(fab.id, 'base', whRetMain),
    fabricId: fab.id,
    variantId: 'base',
    branchId: 'loc_main',
    warehouseLocationId: whRetMain,
    onHandQty: 0,
    reservedQty: 0,
    inTransitQty: 0,
    availableQty: 0,
    avgUnitCost: 1000,
    totalValuation: 0,
    updatedAt: '2026-11-15T00:00:00.000Z',
  });
  cluster.seedDoc('sales', 'sale_orig_1', makeSale());
  cluster.seedDoc('sales', 'sale_void_1', makeSale({ id: 'sale_void_1', invoiceNumber: 'INV-VOID-1', status: 'voided' as any, returnStatus: 'voided' as any }));
  cluster.seedDoc('customers', 'cust_alice', { id: 'cust_alice', name: 'Alice', outstandingBalance: 10000 });
  cluster.seedDoc('customerCreditAccounts', 'cust_alice', { customerId: 'cust_alice', totalPaymentsReceived: 0, outstandingBalance: 10000 });
  cluster.seedDoc('suppliers', 'sup_alpha', { id: 'sup_alpha', name: 'Alpha Mills', paidAmount: 0, outstandingPayable: 20000 });
  cluster.seedDoc('supplierInvoices', 'sinv_alpha_1', {
    id: 'sinv_alpha_1',
    invoiceNumber: 'SI-A1',
    supplierId: 'sup_alpha',
    locationId: 'loc_main',
    grandTotal: 20000,
    paidAmount: 0,
    balanceDue: 20000,
    status: 'posted',
    lines: [],
  });
  cluster.seedDoc('supplierInvoices', 'sinv_beta_1', {
    id: 'sinv_beta_1',
    invoiceNumber: 'SI-B1',
    supplierId: 'sup_beta',
    locationId: 'loc_main',
    grandTotal: 15000,
    paidAmount: 0,
    balanceDue: 15000,
    status: 'posted',
    lines: [],
  });
  cluster.seedDoc('supplierInvoices', 'sinv_alpha_b2', {
    id: 'sinv_alpha_b2',
    invoiceNumber: 'SI-A2-B2',
    supplierId: 'sup_alpha',
    locationId: 'loc_branch_2',
    grandTotal: 12000,
    paidAmount: 0,
    balanceDue: 12000,
    status: 'posted',
    lines: [],
  });
  cluster.seedDoc('bankAccounts', 'bank_a', { id: 'bank_a', bankName: 'HBL Main', accountNumber: '1111', locationId: 'loc_main', currentBalance: 100000 });
  cluster.seedDoc('bankAccounts', 'bank_b', { id: 'bank_b', bankName: 'HBL Branch B', accountNumber: '2222', locationId: 'loc_branch_2', currentBalance: 100000 });
  cluster.seedDoc('posShifts', 'shift_a', { id: 'shift_a', locationId: 'loc_main', status: 'open', cashRefunds: 0, cashExpenses: 0, nonSaleCashIn: 0, expectedCashAtClose: 20000 });
  cluster.seedDoc('cheques', 'chq_a1', {
    id: 'chq_a1',
    chequeNumber: 'CHQ-1001',
    type: 'received',
    partyId: 'cust_alice',
    partyName: 'Alice',
    locationId: 'loc_main',
    amount: 5000,
    status: 'pending',
  });
  cluster.seedDoc('cheques', 'chq_b1', {
    id: 'chq_b1',
    chequeNumber: 'CHQ-2001',
    type: 'received',
    partyId: 'cust_bob',
    partyName: 'Bob',
    locationId: 'loc_branch_2',
    amount: 8000,
    status: 'pending',
  });
  return cluster;
}

describe('Red-Team Round 2 Acceptance Suite (MySQL + Firestore Parity)', () => {
  const closers: Array<() => Promise<void>> = [];

  afterAll(async () => {
    while (closers.length > 0) {
      await closers.pop()!();
    }
  });

  // =========================================================================
  // 1. P0 — Returns & Refunds Red Team (MySQL)
  // =========================================================================
  it('MySQL returns: blocks inflated refund (10k -> 100k), foreign item, customer mismatch, voided sale, missing sale, concurrent double return, and ignores forged voucher/COGS/cashTx', async () => {
    const sql = seedSqlFixture();
    const h = await createHarness({ provider: 'mysql', mysql: sql });
    closers.push(h.close);

    const mgrLogin = await h.postJson('/api/auth/login', { username: 'mgr_a', password: 'mgr_pass_123' });
    const mgrAuth = { Authorization: `Bearer ${mgrLogin.data.token}` };

    // A. Inflated refund: original sale Rs. 10,000 -> fake Rs. 100,000
    const inflated = await h.postJson('/api/erp/returns/post', {
      returnRecord: {
        id: 'ret_inf_1',
        returnNumber: 'RET-INF-1',
        originalSaleId: 'sale_orig_1',
        locationId: 'loc_main',
        customerId: 'cust_alice',
        type: 'refund',
        settlementMethod: 'cash',
        totalRefundValue: 100000,
        returnedItems: [{ fabricId: 'fab_silk_1', variantId: 'base', quantity: 5, unitPrice: 20000 }],
      },
    }, mgrAuth);
    expect(inflated.status).toBe(400);
    expect(inflated.data.code).toBe('REFUND_EXCEEDS_ORIGINAL_SALE');

    // B. Item not in original sale
    const foreignItem = await h.postJson('/api/erp/returns/post', {
      returnRecord: {
        id: 'ret_for_1',
        originalSaleId: 'sale_orig_1',
        locationId: 'loc_main',
        customerId: 'cust_alice',
        type: 'refund',
        settlementMethod: 'cash',
        totalRefundValue: 2000,
        returnedItems: [{ fabricId: 'fab_fake_not_sold', variantId: 'base', quantity: 1 }],
      },
    }, mgrAuth);
    expect(foreignItem.status).toBe(400);
    expect(foreignItem.data.code).toBe('RETURN_ITEM_NOT_IN_SALE');

    // C. Customer mismatch
    const custMismatch = await h.postJson('/api/erp/returns/post', {
      returnRecord: {
        id: 'ret_cm_1',
        originalSaleId: 'sale_orig_1',
        locationId: 'loc_main',
        customerId: 'cust_bob',
        type: 'refund',
        settlementMethod: 'cash',
        totalRefundValue: 2000,
        returnedItems: [{ fabricId: 'fab_silk_1', variantId: 'base', quantity: 1 }],
      },
    }, mgrAuth);
    expect(custMismatch.status).toBe(403);
    expect(custMismatch.data.code).toBe('CUSTOMER_MISMATCH');

    // D. Voided sale
    const voidRet = await h.postJson('/api/erp/returns/post', {
      returnRecord: {
        id: 'ret_void_1',
        originalSaleId: 'sale_void_1',
        locationId: 'loc_main',
        customerId: 'cust_alice',
        type: 'refund',
        settlementMethod: 'cash',
        totalRefundValue: 2000,
        returnedItems: [{ fabricId: 'fab_silk_1', variantId: 'base', quantity: 1 }],
      },
    }, mgrAuth);
    expect(voidRet.status).toBe(409);
    expect(voidRet.data.code).toBe('SALE_NOT_RETURNABLE');

    // E. Non-existent originalSaleId
    const missingSale = await h.postJson('/api/erp/returns/post', {
      returnRecord: {
        id: 'ret_miss_1',
        originalSaleId: 'sale_does_not_exist',
        locationId: 'loc_main',
        type: 'refund',
        settlementMethod: 'cash',
        totalRefundValue: 1000,
        returnedItems: [{ fabricId: 'fab_silk_1', variantId: 'base', quantity: 1 }],
      },
    }, mgrAuth);
    expect(missingSale.status).toBe(404);
    expect(missingSale.data.code).toBe('ORIGINAL_SALE_NOT_FOUND');

    // F. Concurrent double return race with DIFFERENT idempotency keys & forged side effects
    const [r1, r2] = await Promise.all([
      h.postJson('/api/erp/returns/post', {
        idempotencyKey: 'idem_race_ret_1',
        restockCogs: 999999,
        issuedVoucher: { id: 'forged_vch', remainingBalance: 999999, totalCreditAmount: 999999 },
        cashTx: { id: 'forged_ctx', amount: 999999 },
        shiftUpdate: { id: 'shift_a' },
        returnRecord: {
          id: 'ret_race_1',
          returnNumber: 'RET-R1',
          originalSaleId: 'sale_orig_1',
          locationId: 'loc_main',
          customerId: 'cust_alice',
          type: 'refund',
          settlementMethod: 'cash',
          totalRefundValue: 10000,
          returnedItems: [{ fabricId: 'fab_silk_1', variantId: 'base', quantity: 5, costAtSale: 99999 }],
        },
      }, mgrAuth),
      h.postJson('/api/erp/returns/post', {
        idempotencyKey: 'idem_race_ret_2',
        returnRecord: {
          id: 'ret_race_2',
          returnNumber: 'RET-R2',
          originalSaleId: 'sale_orig_1',
          locationId: 'loc_main',
          customerId: 'cust_alice',
          type: 'refund',
          settlementMethod: 'cash',
          totalRefundValue: 10000,
          returnedItems: [{ fabricId: 'fab_silk_1', variantId: 'base', quantity: 5 }],
        },
      }, mgrAuth),
    ]);

    const successes = [r1, r2].filter((r) => r.status === 200);
    const failures = [r1, r2].filter((r) => r.status >= 400);
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    expect(failures[0].status).toBe(409);

    // Server ignored forged restockCogs=999999 and forged costAtSale=99999 (used 5 * 1000 = 5000)
    expect(successes[0].data.restockedCostTotal).toBe(5000);
    expect(successes[0].data.issuedVoucher).toBeNull();

    // Verify sale is now marked full_return and further returns are rejected
    const thirdRet = await h.postJson('/api/erp/returns/post', {
      idempotencyKey: 'idem_race_ret_3',
      returnRecord: {
        id: 'ret_race_3',
        originalSaleId: 'sale_orig_1',
        locationId: 'loc_main',
        customerId: 'cust_alice',
        type: 'refund',
        settlementMethod: 'cash',
        totalRefundValue: 2000,
        returnedItems: [{ fabricId: 'fab_silk_1', variantId: 'base', quantity: 1 }],
      },
    }, mgrAuth);
    expect(thirdRet.status).toBe(409);
    expect(thirdRet.data.code).toBe('SALE_ALREADY_FULLY_RETURNED');

    // Run 12-invariant accounting integrity check
    const integrity = runErpIntegrityCheck({
      chartOfAccounts: buildDefaultChartOfAccounts(),
      journalEntries: sql.getRows('journal_entries') as any,
      journalLines: sql.getRows('journal_lines') as any,
      stockBalances: sql.getRows('stock_balances') as any,
      stockMovements: sql.getRows('stock_movements') as any,
      sales: sql.getRows('sales') as any,
      returns: sql.getRows('returns') as any,
      supplierInvoices: sql.getRows('supplier_invoices') as any,
      paymentAllocations: sql.getRows('payment_allocations') as any,
      stockTransferNotes: sql.getRows('stock_transfers') as any,
      fiscalPeriods: sql.getRows('fiscal_periods') as any,
    });
    const glInv = integrity.invariants.find((i) => i.code === 'INV-01' || i.title.toLowerCase().includes('debit'));
    if (glInv) {
      expect(glInv.status).toBe('PASS');
    }
    expect(integrity.invariants.filter((i) => i.status === 'CRITICAL' && i.title.toLowerCase().includes('journal'))).toHaveLength(0);
  });

  // =========================================================================
  // 2. P0 — Returns & Refunds Red Team (Firestore Parity)
  // =========================================================================
  it('Firestore returns: blocks inflated refund, foreign item, customer mismatch, voided sale, and concurrent double-return race', async () => {
    const fs = await seedFirestoreFixture();
    const h = await createHarness({ provider: 'firestore', firestore: fs });
    closers.push(h.close);

    const mgrLogin = await h.postJson('/api/auth/login', { username: 'mgr_a', password: 'mgr_pass_123' });
    const mgrAuth = { Authorization: `Bearer ${mgrLogin.data.token}` };

    const inflated = await h.postJson('/api/erp/returns/post', {
      returnRecord: {
        id: 'fs_ret_inf',
        originalSaleId: 'sale_orig_1',
        locationId: 'loc_main',
        customerId: 'cust_alice',
        type: 'refund',
        settlementMethod: 'cash',
        totalRefundValue: 100000,
        returnedItems: [{ fabricId: 'fab_silk_1', variantId: 'base', quantity: 5 }],
      },
    }, mgrAuth);
    expect(inflated.status).toBe(400);
    expect(inflated.data.code).toBe('REFUND_EXCEEDS_ORIGINAL_SALE');

    const [r1, r2] = await Promise.all([
      h.postJson('/api/erp/returns/post', {
        idempotencyKey: 'fs_idem_r1',
        issuedVoucher: { id: 'fs_forged_vch', remainingBalance: 999999 },
        returnRecord: {
          id: 'fs_ret_r1',
          returnNumber: 'FS-R1',
          originalSaleId: 'sale_orig_1',
          locationId: 'loc_main',
          customerId: 'cust_alice',
          type: 'refund',
          settlementMethod: 'voucher',
          totalRefundValue: 10000,
          returnedItems: [{ fabricId: 'fab_silk_1', variantId: 'base', quantity: 5, costAtSale: 99999 }],
        },
      }, mgrAuth),
      h.postJson('/api/erp/returns/post', {
        idempotencyKey: 'fs_idem_r2',
        returnRecord: {
          id: 'fs_ret_r2',
          returnNumber: 'FS-R2',
          originalSaleId: 'sale_orig_1',
          locationId: 'loc_main',
          customerId: 'cust_alice',
          type: 'refund',
          settlementMethod: 'voucher',
          totalRefundValue: 10000,
          returnedItems: [{ fabricId: 'fab_silk_1', variantId: 'base', quantity: 5 }],
        },
      }, mgrAuth),
    ]);

    const successes = [r1, r2].filter((r) => r.status === 200);
    const failures = [r1, r2].filter((r) => r.status >= 400);
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    expect(failures[0].status).toBe(409);
    // Voucher issued with exact server-derived Rs. 10,000 balance (NOT forged Rs. 999,999)
    expect(successes[0].data.issuedVoucher?.remainingBalance).toBe(10000);
    expect(fs.getDoc('returnVouchers', 'fs_forged_vch')).toBeUndefined();
  });

  // =========================================================================
  // 3. P0 — Payment, Expense, Allocation & Cheque Red Team (MySQL + Firestore)
  // =========================================================================
  it('blocks negative/zero/excessive cash expenses, cross-supplier allocations, cross-branch banks, and forged cheque clearing on MySQL & Firestore', async () => {
    const sql = seedSqlFixture();
    const hSql = await createHarness({ provider: 'mysql', mysql: sql });
    closers.push(hSql.close);
    const fs = await seedFirestoreFixture();
    const hFs = await createHarness({ provider: 'firestore', firestore: fs });
    closers.push(hFs.close);

    for (const [label, h] of [['mysql', hSql], ['firestore', hFs]] as const) {
      const login = await h.postJson('/api/auth/login', { username: 'mgr_a', password: 'mgr_pass_123' });
      const auth = { Authorization: `Bearer ${login.data.token}` };

      // Negative cash expense rejected
      const negExp = await h.postJson('/api/erp/cash/expense', {
        cashTx: { id: `neg_${label}`, locationId: 'loc_main', type: 'cash_out', amount: -5000, category: 'misc' },
      }, auth);
      expect(negExp.status).toBe(400);
      expect(negExp.data.code).toBe('INVALID_AMOUNT');

      // Excessive cash expense rejected
      const hugeExp = await h.postJson('/api/erp/cash/expense', {
        cashTx: { id: `huge_${label}`, locationId: 'loc_main', type: 'cash_out', amount: 999_999_999, category: 'misc' },
      }, auth);
      expect(hugeExp.status).toBe(400);
      expect(hugeExp.data.code).toBe('AMOUNT_EXCEEDS_LIMIT');

      // Invalid cashTx.type rejected
      const badType = await h.postJson('/api/erp/cash/expense', {
        cashTx: { id: `bt_${label}`, locationId: 'loc_main', type: 'steal_cash', amount: 100 },
      }, auth);
      expect(badType.status).toBe(400);
      expect(badType.data.code).toBe('INVALID_CASH_TX');

      // Cross-branch bank account rejected
      const crossBank = await h.postJson('/api/erp/cash/expense', {
        cashTx: { id: `xb_${label}`, locationId: 'loc_main', type: 'cash_out', amount: 1000, fromType: 'bank' },
        bankAccountId: 'bank_b',
      }, auth);
      expect(crossBank.status).toBe(403);
      expect(crossBank.data.code).toBe('BRANCH_SCOPE_DENIED');

      // Cross-supplier invoice allocation rejected
      const crossAlloc = await h.postJson('/api/erp/purchasing/payment', {
        paymentId: `sp_xa_${label}`,
        supplierId: 'sup_alpha',
        locationId: 'loc_main',
        amount: 5000,
        allocations: [{ supplierInvoiceId: 'sinv_beta_1', allocatedAmount: 5000 }],
      }, auth);
      expect(crossAlloc.status).toBe(403);
      expect(crossAlloc.data.code).toBe('INVOICE_OWNERSHIP_DENIED');

      // Over-allocation beyond payment amount rejected
      const overAlloc = await h.postJson('/api/erp/purchasing/payment', {
        paymentId: `sp_oa_${label}`,
        supplierId: 'sup_alpha',
        locationId: 'loc_main',
        amount: 5000,
        allocations: [{ supplierInvoiceId: 'sinv_alpha_1', allocatedAmount: 9000 }],
      }, auth);
      expect(overAlloc.status).toBe(400);
      expect(overAlloc.data.code).toBe('ALLOCATION_EXCEEDS_PAYMENT');

      // Missing cheque status rejected (404)
      const missingChq = await h.postJson('/api/erp/cheques/status', {
        cheque: { id: 'chq_ghost', locationId: 'loc_main', amount: 999999, type: 'received' },
        newStatus: 'cleared',
      }, auth);
      expect(missingChq.status).toBe(404);
      expect(missingChq.data.code).toBe('CHEQUE_NOT_FOUND');

      // Cross-branch cheque rejected (403)
      const crossChq = await h.postJson('/api/erp/cheques/status', {
        cheque: { id: 'chq_b1', locationId: 'loc_main', amount: 1, type: 'received' },
        newStatus: 'cleared',
      }, auth);
      expect(crossChq.status).toBe(403);
      expect(crossChq.data.code).toBe('BRANCH_SCOPE_DENIED');

      // Invalid cheque status rejected (400)
      const badChqStatus = await h.postJson('/api/erp/cheques/status', {
        cheque: { id: 'chq_a1', locationId: 'loc_main' },
        newStatus: 'magically_paid',
      }, auth);
      expect(badChqStatus.status).toBe(400);
      expect(badChqStatus.data.code).toBe('INVALID_CHEQUE_STATUS');

      // Valid cheque clearing ignores forged client amount (uses DB Rs. 5,000, NOT Rs. 999,999)
      const clearOk = await h.postJson('/api/erp/cheques/status', {
        cheque: { id: 'chq_a1', locationId: 'loc_main', amount: 999999 },
        updatedCheque: { id: 'chq_a1', amount: 999999, status: 'cleared' },
        newStatus: 'cleared',
        bankAccountId: 'bank_a',
      }, auth);
      expect(clearOk.status).toBe(200);
      expect(clearOk.data.updatedCheque?.amount).toBe(5000);
    }

    // Verify bank_a received exactly Rs. 5,000 (100000 + 5000 = 105000) on both backends
    const sqlBankA = sql.getRows('bank_accounts').find((b) => b.id === 'bank_a');
    expect(sqlBankA?.currentBalance).toBe(105000);
    const fsBankA = fs.getDoc('bankAccounts', 'bank_a');
    expect(fsBankA?.currentBalance).toBe(105000);
  });

  // =========================================================================
  // 4. P0 — Manager Override Binding & Single-Use Race
  // =========================================================================
  it('enforces single-branch override scoping, operator/target/maxAmount bindings, and single-use atomic consumption', async () => {
    const sql = seedSqlFixture();
    const h = await createHarness({ provider: 'mysql', mysql: sql });
    closers.push(h.close);

    const cashierLogin = await h.postJson('/api/auth/login', { username: 'cashier1', password: 'cash_pass_123' });
    const cashAuth = { Authorization: `Bearer ${cashierLogin.data.token}` };

    // A. Branch A manager omitting branchId MUST NOT mint a wildcard 'all' override token
    const ovrRes = await h.postJson('/api/auth/verify-override', {
      staffIdOrUsername: 'mgr_a',
      pin: '7788',
      action: 'refund_return',
      requestedByStaffId: 'usr_cashier',
      targetId: 'sale_orig_1',
      maxAmount: 5000,
    });
    expect(ovrRes.status).toBe(200);
    const token = ovrRes.data.overrideToken;
    expect(typeof token).toBe('string');

    // Fails for another branch
    expect(
      verifyOverrideTokenClaims(token, 'refund_return', 'loc_branch_2', SIGNING_SECRET, {
        requestingStaffId: 'usr_cashier',
        targetId: 'sale_orig_1',
        amount: 2000,
      }).valid
    ).toBe(false);

    // Fails for different operator
    expect(
      verifyOverrideTokenClaims(token, 'refund_return', 'loc_main', SIGNING_SECRET, {
        requestingStaffId: 'usr_other_cashier',
        targetId: 'sale_orig_1',
        amount: 2000,
      }).valid
    ).toBe(false);

    // Fails for different target sale
    expect(
      verifyOverrideTokenClaims(token, 'refund_return', 'loc_main', SIGNING_SECRET, {
        requestingStaffId: 'usr_cashier',
        targetId: 'sale_other',
        amount: 2000,
      }).valid
    ).toBe(false);

    // Fails when amount exceeds maxAmount
    expect(
      verifyOverrideTokenClaims(token, 'refund_return', 'loc_main', SIGNING_SECRET, {
        requestingStaffId: 'usr_cashier',
        targetId: 'sale_orig_1',
        amount: 9000,
      }).valid
    ).toBe(false);

    // B. Single-use atomic race: two concurrent requests using same valid override token
    const [o1, o2] = await Promise.all([
      h.postJson('/api/erp/returns/post', {
        idempotencyKey: 'ovr_race_1',
        returnRecord: {
          id: 'ret_ovr_1',
          returnNumber: 'RO-1',
          originalSaleId: 'sale_orig_1',
          locationId: 'loc_main',
          customerId: 'cust_alice',
          type: 'refund',
          settlementMethod: 'cash',
          totalRefundValue: 2000,
          returnedItems: [{ fabricId: 'fab_silk_1', variantId: 'base', quantity: 1 }],
        },
      }, { ...cashAuth, 'x-erp-override': token }),
      h.postJson('/api/erp/returns/post', {
        idempotencyKey: 'ovr_race_2',
        returnRecord: {
          id: 'ret_ovr_2',
          returnNumber: 'RO-2',
          originalSaleId: 'sale_orig_1',
          locationId: 'loc_main',
          customerId: 'cust_alice',
          type: 'refund',
          settlementMethod: 'cash',
          totalRefundValue: 2000,
          returnedItems: [{ fabricId: 'fab_silk_1', variantId: 'base', quantity: 1 }],
        },
      }, { ...cashAuth, 'x-erp-override': token }),
    ]);
    const ovrOk = [o1, o2].filter((r) => r.status === 200);
    const ovrFail = [o1, o2].filter((r) => r.status === 403);
    expect(ovrOk).toHaveLength(1);
    expect(ovrFail).toHaveLength(1);

    // Direct unit check: issueOverrideToken refuses wildcard 'all' for single-branch approver
    const directTok = issueOverrideToken(
      {
        id: 'usr_mgr',
        name: 'Branch A Manager',
        role: 'store_manager',
        assignedLocationId: 'loc_main',
      },
      'refund_return',
      'all',
      SIGNING_SECRET
    );
    expect(verifyOverrideTokenClaims(directTok, 'refund_return', 'loc_branch_2', SIGNING_SECRET).valid).toBe(false);
    expect(verifyOverrideTokenClaims(directTok, 'refund_return', 'loc_main', SIGNING_SECRET).valid).toBe(true);
  });

  // =========================================================================
  // 5. P0 — Idempotency Payload-Mismatch Rejection (MySQL + Firestore)
  // =========================================================================
  it('rejects reusing an idempotency key with a modified payload (409 IDEMPOTENCY_PAYLOAD_MISMATCH)', async () => {
    const sql = seedSqlFixture();
    const hSql = await createHarness({ provider: 'mysql', mysql: sql });
    closers.push(hSql.close);
    const fs = await seedFirestoreFixture();
    const hFs = await createHarness({ provider: 'firestore', firestore: fs });
    closers.push(hFs.close);

    for (const h of [hSql, hFs]) {
      const login = await h.postJson('/api/auth/login', { username: 'mgr_a', password: 'mgr_pass_123' });
      const auth = { Authorization: `Bearer ${login.data.token}` };

      const first = await h.postJson('/api/erp/cash/expense', {
        idempotencyKey: 'idem_mismatch_key_1',
        cashTx: { id: 'ctx_mm_1', locationId: 'loc_main', type: 'cash_out', amount: 1000, category: 'tea' },
      }, auth);
      expect(first.status).toBe(200);
      expect(first.data.status).toBe('applied');

      // Exact replay -> duplicate_ignored
      const replay = await h.postJson('/api/erp/cash/expense', {
        idempotencyKey: 'idem_mismatch_key_1',
        cashTx: { id: 'ctx_mm_1', locationId: 'loc_main', type: 'cash_out', amount: 1000, category: 'tea' },
      }, auth);
      expect(replay.status).toBe(200);
      expect(replay.data.status).toBe('duplicate_ignored');

      // Same key, DIFFERENT amount -> 409 IDEMPOTENCY_PAYLOAD_MISMATCH
      const tampered = await h.postJson('/api/erp/cash/expense', {
        idempotencyKey: 'idem_mismatch_key_1',
        cashTx: { id: 'ctx_mm_1', locationId: 'loc_main', type: 'cash_out', amount: 5000, category: 'tea' },
      }, auth);
      expect(tampered.status).toBe(409);
      expect(tampered.data.code).toBe('IDEMPOTENCY_PAYLOAD_MISMATCH');
    }
  });

  // =========================================================================
  // 6. P0/P1 — Cross-Branch Scope & 8-Role Authorization Matrix
  // =========================================================================
  it('enforces strict branch access (no empty/all bypass) and multi-role RBAC matrix', async () => {
    const branchRoles = ['cashier', 'store_manager', 'branch_admin', 'inventory_manager'] as const;
    for (const role of branchRoles) {
      const now = Date.now();
      const session = {
        staffId: `u_${role}`,
        username: role,
        name: role,
        role,
        assignedLocationId: 'loc_main',
        sessionVersion: 1,
        iat: now,
        exp: now + 60_000,
      };
      expect(userHasBranchAccess(session, 'loc_main')).toBe(true);
      expect(userHasBranchAccess(session, 'loc_branch_2')).toBe(false);
      expect(userHasBranchAccess(session, 'all')).toBe(false);
      expect(userHasBranchAccess(session, '')).toBe(false);
    }

    // 8-role matrix sanity
    expect(rolePermitsAction('cashier', 'refund_return')).toBe(false);
    expect(rolePermitsAction('cashier', 'supplier_payment')).toBe(false);
    expect(rolePermitsAction('cashier', 'stock_adjustment')).toBe(false);
    expect(rolePermitsAction('cashier', 'journal_post')).toBe(false);
    expect(rolePermitsAction('store_manager', 'refund_return')).toBe(true);
    expect(rolePermitsAction('store_manager', 'period_close')).toBe(false);
    expect(rolePermitsAction('branch_admin', 'user_management')).toBe(false);
    expect(rolePermitsAction('inventory_manager', 'stock_adjustment')).toBe(true);
    expect(rolePermitsAction('inventory_manager', 'cash_operation')).toBe(false);
    expect(rolePermitsAction('accountant', 'journal_post')).toBe(true);
    expect(rolePermitsAction('accountant', 'refund_return')).toBe(false);
    expect(rolePermitsAction('auditor', 'cash_operation')).toBe(false);
    expect(rolePermitsAction('auditor', 'journal_post')).toBe(false);
    expect(rolePermitsAction('super_admin', 'user_management')).toBe(true);

    // Anonymous request rejected with 401
    const sql = seedSqlFixture();
    const h = await createHarness({ provider: 'mysql', mysql: sql });
    closers.push(h.close);
    const anonRes = await h.postJson('/api/erp/returns/post', {
      returnRecord: { id: 'anon_r', locationId: 'loc_main', returnedItems: [] },
    });
    expect(anonRes.status).toBe(401);
  });

  // =========================================================================
  // 7. Round 3 — Customer Overpayment & Server-Derived Response (MySQL + Firestore)
  // =========================================================================
  it('blocks customer credit overpayment and ignores forged client creditTx fields on MySQL & Firestore', async () => {
    const sql = seedSqlFixture();
    const hSql = await createHarness({ provider: 'mysql', mysql: sql });
    closers.push(hSql.close);
    const fs = await seedFirestoreFixture();
    const hFs = await createHarness({ provider: 'firestore', firestore: fs });
    closers.push(hFs.close);

    for (const [label, h] of [['mysql', hSql], ['firestore', hFs]] as const) {
      const login = await h.postJson('/api/auth/login', { username: 'mgr_a', password: 'mgr_pass_123' });
      const auth = { Authorization: `Bearer ${login.data.token}` };

      // Customer Alice owes Rs. 10,000 -> paying Rs. 15,000 MUST be rejected
      const overpay = await h.postJson('/api/erp/credit/payment', {
        paymentId: `cp_over_${label}`,
        customerId: 'cust_alice',
        locationId: 'loc_main',
        amount: 15000,
        paymentMode: 'cash',
      }, auth);
      expect(overpay.status).toBe(400);
      expect(overpay.data.code).toBe('OVERPAYMENT_NOT_ALLOWED');

      // Valid payment with forged client creditTx (amount: 999999, createdBy: 'spoofed')
      const validPay = await h.postJson('/api/erp/credit/payment', {
        paymentId: `cp_ok_${label}`,
        customerId: 'cust_alice',
        locationId: 'loc_main',
        amount: 4000,
        paymentMode: 'cash',
        creditTx: { id: `forged_ctx_${label}`, amount: 999999, createdBy: 'spoofed_admin', locationId: 'loc_branch_2' },
      }, auth);
      expect(validPay.status).toBe(200);
      expect(validPay.data.creditTx?.amount).toBe(4000);
      expect(validPay.data.creditTx?.createdBy).not.toBe('spoofed_admin');
      expect(validPay.data.creditTx?.locationId).toBe('loc_main');
    }

    const sqlCust = sql.getRows('customer_credit_accounts').find((c) => c.customerId === 'cust_alice');
    expect(sqlCust?.outstandingBalance).toBe(6000);
    const fsCust = fs.getDoc('customerCreditAccounts', 'cust_alice');
    expect(fsCust?.outstandingBalance).toBe(6000);
  });

  // =========================================================================
  // 8. Round 3 — Supplier Payment Limit & Cross-Branch Invoice Allocation (MySQL + Firestore)
  // =========================================================================
  it('enforces supplier payment safety limit and blocks cross-branch invoice allocation (explicit & FIFO) on MySQL & Firestore', async () => {
    const sql = seedSqlFixture();
    const hSql = await createHarness({ provider: 'mysql', mysql: sql });
    closers.push(hSql.close);
    const fs = await seedFirestoreFixture();
    const hFs = await createHarness({ provider: 'firestore', firestore: fs });
    closers.push(hFs.close);

    for (const [label, h] of [['mysql', hSql], ['firestore', hFs]] as const) {
      const login = await h.postJson('/api/auth/login', { username: 'mgr_a', password: 'mgr_pass_123' });
      const auth = { Authorization: `Bearer ${login.data.token}` };

      // Excessive supplier payment amount
      const hugePay = await h.postJson('/api/erp/purchasing/payment', {
        paymentId: `sp_huge_${label}`,
        supplierId: 'sup_alpha',
        locationId: 'loc_main',
        amount: 999_999_999,
      }, auth);
      expect(hugePay.status).toBe(400);
      expect(hugePay.data.code).toBe('AMOUNT_EXCEEDS_LIMIT');

      // Same supplier (sup_alpha) but invoice belongs to loc_branch_2 -> 403 BRANCH_SCOPE_DENIED
      const crossBranchAlloc = await h.postJson('/api/erp/purchasing/payment', {
        paymentId: `sp_xb_${label}`,
        supplierId: 'sup_alpha',
        locationId: 'loc_main',
        amount: 5000,
        allocations: [{ supplierInvoiceId: 'sinv_alpha_b2', allocatedAmount: 5000 }],
      }, auth);
      expect(crossBranchAlloc.status).toBe(403);
      expect(crossBranchAlloc.data.code).toBe('BRANCH_SCOPE_DENIED');

      // FIFO auto-allocation for Rs. 20,000 must only allocate to loc_main invoice (sinv_alpha_1), never sinv_alpha_b2
      const fifoPay = await h.postJson('/api/erp/purchasing/payment', {
        paymentId: `sp_fifo_${label}`,
        supplierId: 'sup_alpha',
        locationId: 'loc_main',
        amount: 20000,
      }, auth);
      expect(fifoPay.status).toBe(200);
    }

    const sqlInvB2 = sql.getRows('supplier_invoices').find((i) => i.id === 'sinv_alpha_b2');
    expect(sqlInvB2?.balanceDue).toBe(12000);
    expect(sqlInvB2?.paidAmount).toBe(0);
    const fsInvB2 = fs.getDoc('supplierInvoices', 'sinv_alpha_b2');
    expect(fsInvB2?.balanceDue).toBe(12000);
    expect(fsInvB2?.paidAmount).toBe(0);
  });

  // =========================================================================
  // 9. Round 3 — Fail-Closed Missing Bank/Shift & ChequeId-Only + Duplicate Transition (MySQL + Firestore)
  // =========================================================================
  it('fails closed on missing bank/shift IDs, supports chequeId-only status updates, and blocks duplicate cheque transitions on MySQL & Firestore', async () => {
    const sql = seedSqlFixture();
    const hSql = await createHarness({ provider: 'mysql', mysql: sql });
    closers.push(hSql.close);
    const fs = await seedFirestoreFixture();
    const hFs = await createHarness({ provider: 'firestore', firestore: fs });
    closers.push(hFs.close);

    for (const [label, h] of [['mysql', hSql], ['firestore', hFs]] as const) {
      const login = await h.postJson('/api/auth/login', { username: 'mgr_a', password: 'mgr_pass_123' });
      const auth = { Authorization: `Bearer ${login.data.token}` };

      // Cash expense referencing nonexistent bankAccountId -> 404 BANK_ACCOUNT_NOT_FOUND
      const ghostBank = await h.postJson('/api/erp/cash/expense', {
        cashTx: { id: `gb_${label}`, locationId: 'loc_main', type: 'cash_out', amount: 500, fromType: 'bank' },
        bankAccountId: 'bank_does_not_exist',
      }, auth);
      expect(ghostBank.status).toBe(404);
      expect(ghostBank.data.code).toBe('BANK_ACCOUNT_NOT_FOUND');

      // Cash expense referencing nonexistent shiftId -> 400 INVALID_SHIFT
      const ghostShift = await h.postJson('/api/erp/cash/expense', {
        cashTx: { id: `gs_${label}`, locationId: 'loc_main', type: 'cash_out', amount: 500, shiftId: 'shift_does_not_exist' },
      }, auth);
      expect(ghostShift.status).toBe(400);
      expect(ghostShift.data.code).toBe('INVALID_SHIFT');

      // Cheque status with ONLY { chequeId, newStatus } (no client cheque.locationId!)
      const crossChq = await h.postJson('/api/erp/cheques/status', {
        chequeId: 'chq_b1',
        newStatus: 'deposited',
      }, auth);
      expect(crossChq.status).toBe(403);
      expect(crossChq.data.code).toBe('BRANCH_SCOPE_DENIED');

      const depOk = await h.postJson('/api/erp/cheques/status', {
        chequeId: 'chq_a1',
        newStatus: 'deposited',
      }, auth);
      expect(depOk.status).toBe(200);
      expect(depOk.data.updatedCheque?.status).toBe('deposited');

      // Duplicate transition deposited -> deposited with a DIFFERENT idempotency key MUST fail with 409 INVALID_CHEQUE_TRANSITION
      const dupDep = await h.postJson('/api/erp/cheques/status', {
        idempotencyKey: `dup_dep_bypass_${label}`,
        chequeId: 'chq_a1',
        newStatus: 'deposited',
      }, auth);
      expect(dupDep.status).toBe(409);
      expect(dupDep.data.code).toBe('INVALID_CHEQUE_TRANSITION');

      // Clearing with nonexistent bankAccountId -> 404 BANK_ACCOUNT_NOT_FOUND
      const clearGhostBank = await h.postJson('/api/erp/cheques/status', {
        chequeId: 'chq_a1',
        newStatus: 'cleared',
        bankAccountId: 'bank_does_not_exist',
      }, auth);
      expect(clearGhostBank.status).toBe(404);
      expect(clearGhostBank.data.code).toBe('BANK_ACCOUNT_NOT_FOUND');

      // Valid deposited -> cleared succeeds once; second clear fails with 409
      const clrOk = await h.postJson('/api/erp/cheques/status', {
        chequeId: 'chq_a1',
        newStatus: 'cleared',
        bankAccountId: 'bank_a',
      }, auth);
      expect(clrOk.status).toBe(200);
      expect(clrOk.data.updatedCheque?.amount).toBe(5000);

      const dupClr = await h.postJson('/api/erp/cheques/status', {
        chequeId: 'chq_a1',
        newStatus: 'bounced',
      }, auth);
      expect(dupClr.status).toBe(409);
      expect(dupClr.data.code).toBe('ALREADY_FINALIZED');
    }
  });

  // =========================================================================
  // 10. Round 3 — Strict INSERT (No Silent Overwrite) & Double Period Close (MySQL)
  // =========================================================================
  it('rejects duplicate supplier_invoices / goods_received_notes inserts and double fiscal period close on MySQL', async () => {
    const sql = seedSqlFixture();
    const h = await createHarness({ provider: 'mysql', mysql: sql });
    closers.push(h.close);

    const adminLogin = await h.postJson('/api/auth/login', { username: 'admin', password: 'admin_pass_123' });
    const adminAuth = { Authorization: `Bearer ${adminLogin.data.token}` };

    // Duplicate supplier invoice ID must not silently overwrite sinv_alpha_1
    const dupInv = await h.postJson('/api/erp/purchasing/invoice', {
      invoice: {
        id: 'sinv_alpha_1',
        invoiceNumber: 'SI-A1-TAMPER',
        supplierId: 'sup_alpha',
        locationId: 'loc_main',
        grandTotal: 1,
        balanceDue: 1,
        lines: [],
      },
    }, adminAuth);
    expect(dupInv.status).toBe(409);
    const preservedInv = sql.getRows('supplier_invoices').find((i) => i.id === 'sinv_alpha_1');
    expect(preservedInv?.grandTotal).toBe(20000);

    // Seed a GRN then attempt duplicate GRN insert
    sql.seedTable('goods_received_notes', [
      { id: 'grn_orig_1', grnNumber: 'GRN-1', supplierId: 'sup_alpha', locationId: 'loc_main', totalReceivedValue: 10000 },
    ]);
    const dupGrn = await h.postJson('/api/erp/purchasing/grn', {
      grn: {
        id: 'grn_orig_1',
        grnNumber: 'GRN-1-TAMPER',
        supplierId: 'sup_alpha',
        locationId: 'loc_main',
        totalReceivedValue: 1,
        items: [],
      },
    }, adminAuth);
    expect(dupGrn.status).toBe(409);

    // Close fiscal period once -> 200; close same period again (even with fresh idempotencyKey) -> 409 FISCAL_PERIOD_ALREADY_CLOSED
    const fp = buildDefaultFiscalPeriod('2026-11-15');
    const close1 = await h.postJson('/api/erp/accounting/close-period', {
      idempotencyKey: 'fp_close_1',
      fiscalPeriod: fp,
      locationId: 'loc_main',
    }, adminAuth);
    expect(close1.status).toBe(200);

    const close2 = await h.postJson('/api/erp/accounting/close-period', {
      idempotencyKey: 'fp_close_2',
      fiscalPeriod: fp,
      locationId: 'loc_main',
    }, adminAuth);
    expect(close2.status).toBe(409);
    expect(close2.data.code).toBe('FISCAL_PERIOD_ALREADY_CLOSED');
  });

  // =========================================================================
  // 11. Round 3 — Expired Manager Override Token Rejected
  // =========================================================================
  it('rejects expired manager override tokens', () => {
    const expiredToken = issueOverrideToken(
      {
        id: 'usr_mgr',
        name: 'Branch A Manager',
        role: 'store_manager',
        assignedLocationId: 'loc_main',
      },
      'refund_return',
      'loc_main',
      SIGNING_SECRET,
      {
        requestedByStaffId: 'usr_cashier',
        targetId: 'sale_orig_1',
        maxAmount: 5000,
      }
    );
    // Decode and re-verify past the 2-minute TTL by checking with Date.now spoof
    const origNow = Date.now;
    try {
      Date.now = () => origNow() + 3 * 60 * 1000; // +3 minutes (> 2 min TTL)
      const check = verifyOverrideTokenClaims(expiredToken, 'refund_return', 'loc_main', SIGNING_SECRET, {
        requestingStaffId: 'usr_cashier',
        targetId: 'sale_orig_1',
        amount: 2000,
      });
      expect(check.valid).toBe(false);
    } finally {
      Date.now = origNow;
    }
  });
});
