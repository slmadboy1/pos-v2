import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { buildDefaultFiscalPeriod } from '../erp/accountingEngine';
import { hashSecretScrypt, issueSessionTokenForUser } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { applyServerMysqlMigrations, SERVER_MYSQL_MIGRATIONS } from '../server/mysqlMigrations';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import type { UserRole } from '../types';

const SIGNING_SECRET = 'mysql_cheques_accounts_test_secret_32bytes!!';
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

const EXTENDED_TEST_COLUMNS: Record<string, string[]> = {
  cheques: [
    'id', 'chequeNumber', 'type', 'partyId', 'partyName', 'partyType', 'locationId', 'amount',
    'status', 'issueDate', 'dueDate', 'receivedOrIssuedDate', 'expectedDepositDate',
    'clearedDate', 'bouncedDate', 'bounceReason', 'bankName', 'branchName', 'accountReference',
    'isOwnCheque', 'originalOwnerName', 'originalOwnerAccount',
    'bankAccountId', 'relatedInvoiceOrPo', 'relatedSaleId', 'notes', 'accountingState',
    'partyAccountDeltaApplied', 'linkedCustomerTxId', 'linkedSupplierTxId', 'isThirdPartyEndorsed',
    'endorsedToSupplierId', 'endorsedToSupplierName', 'endorsedDate', 'endorsedBy', 'endorsedNotes',
    'endorsedAccountingState', 'endorsedSupplierDeltaApplied', 'endorsedSupplierTxId',
    'bankBalanceApplied', 'isArchived', 'archivedAt', 'archivedBy', 'replacedByChequeId',
    'reminderEnabled', 'reminderDate', 'reminderDaysBefore', 'reminderNotes',
    'reminderConfigJson', 'attachmentsJson', 'statusHistory', 'updatedAt',
  ],
  customer_credit_txs: [
    'id', 'customerId', 'locationId', 'saleId', 'invoiceNumber', 'receiptNumber', 'date', 'type',
    'amount', 'balanceAfter', 'paymentMode', 'referenceNumber', 'description', 'createdBy',
    'handledBy', 'fromType', 'fromDetails', 'toType', 'toDetails', 'bankAccountId', 'notes',
  ],
  supplier_transactions: [
    'id', 'supplierId', 'supplierName', 'locationId', 'date', 'type', 'amount', 'paymentMethod',
    'referenceNumber', 'createdBy', 'notes', 'itemsSummary', 'lineItems', 'vendorReturnId',
  ],
  bank_accounts: [
    'id', 'bankName', 'accountName', 'accountNumber', 'accountType', 'branch', 'currency',
    'locationId', 'balance', 'currentBalance',
  ],
  hand_exchanges: [
    'id', 'locationId', 'partyName', 'partyPhone', 'type', 'direction', 'amount', 'settledAmount',
    'status', 'date', 'dueDate', 'expectedReturnDate', 'purpose', 'notes', 'settlementNotes', 'handledBy',
  ],
};

async function createChequeHarness(mysql: AcidSqlCluster) {
  const createConnectionWithShowColumns = async () => {
    const conn: any = await mysql.createConnection();
    const origQuery = conn.query.bind(conn);
    conn.query = async (sqlRaw: string, params?: any[]) => {
      const m = String(sqlRaw || '').trim().match(/^SHOW\s+COLUMNS\s+FROM\s+`?([a-zA-Z0-9_]+)`?$/i);
      if (m && EXTENDED_TEST_COLUMNS[m[1]]) {
        return [EXTENDED_TEST_COLUMNS[m[1]].map((Field) => ({ Field })), []];
      }
      return origQuery(sqlRaw, params);
    };
    conn.execute = conn.query;
    return conn;
  };

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'mysql' }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'MySQL Error',
    createConnection: createConnectionWithShowColumns,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  activeServers.push(server);
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral HTTP server');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function postJson(routePath: string, body: any, token?: string) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${routePath}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  return { postJson };
}

function seedFixture() {
  const sql = new AcidSqlCluster();
  const pwd = hashSecretScrypt('test_pass_123');
  for (const role of ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'cashier'] as UserRole[]) {
    sql.seedTable('staff_users', [
      {
        id: `usr_${role}`,
        username: role,
        name: `Test ${role}`,
        role,
        assignedLocationId: role === 'super_admin' || role === 'accountant' ? 'all' : BRANCH_A,
        active: 1,
        sessionVersion: 1,
      },
    ]);
    sql.seedTable('staff_credentials_private', [
      {
        staffId: `usr_${role}`,
        username: role,
        passwordHash: pwd.hash,
        pinHash: '',
        credentialSalt: pwd.salt,
      },
    ]);
  }
  sql.seedTable('fiscal_periods', [buildDefaultFiscalPeriod(new Date().toISOString().slice(0, 10))]);
  sql.seedTable('customers', [
    { id: 'cust_1', name: 'Ayesha Fabrics', phone: '03001112233', creditLimit: 100000, outstandingBalance: 25000, totalPurchases: 25000 },
  ]);
  sql.seedTable('customer_credit_accounts', [
    {
      customerId: 'cust_1',
      customerName: 'Ayesha Fabrics',
      customerPhone: '03001112233',
      creditLimit: 100000,
      creditPeriodDays: 30,
      totalCreditSales: 25000,
      totalPaymentsReceived: 0,
      outstandingBalance: 25000,
      isBlocked: 0,
    },
  ]);
  sql.seedTable('suppliers', [
    { id: 'sup_1', name: 'Chenab Looms', locationId: BRANCH_A, totalPurchases: 50000, paidAmount: 10000, outstandingPayable: 40000 },
    { id: 'sup_2', name: 'Nishat Yarns', locationId: BRANCH_A, totalPurchases: 30000, paidAmount: 5000, outstandingPayable: 25000 },
    { id: 'sup_b', name: 'Branch B Mills', locationId: BRANCH_B, totalPurchases: 10000, paidAmount: 0, outstandingPayable: 10000 },
  ]);
  sql.seedTable('bank_accounts', [
    {
      id: 'bank_a',
      bankName: 'HBL Main',
      accountName: 'HBL Main (9876)',
      accountNumber: '0011223344559876',
      accountType: 'current',
      branch: 'Main',
      currency: 'PKR',
      locationId: BRANCH_A,
      balance: 100000,
      currentBalance: 100000,
    },
    {
      id: 'bank_b',
      bankName: 'MCB Branch B',
      accountName: 'MCB B (4321)',
      accountNumber: '9988776655444321',
      accountType: 'current',
      branch: 'Branch B',
      currency: 'PKR',
      locationId: BRANCH_B,
      balance: 50000,
      currentBalance: 50000,
    },
  ]);
  return sql;
}

describe('MySQL Cheque Management & Related Accounts Integration', () => {
  it('registers pending customer cheque, rejects duplicates, clears it with AR + bank + balanced GL', async () => {
    const sql = seedFixture();
    const h = await createChequeHarness(sql);
    const mgr = tokenFor('store_manager', BRANCH_A);

    // Register pending_account received cheque (does not deduct AR yet)
    const reg = await h.postJson(
      '/api/erp/cheques/register',
      {
        cheque: {
          id: 'chq_pend_1',
          chequeNumber: 'CHQ-1001',
          type: 'received',
          partyType: 'customer',
          partyId: 'cust_1',
          partyName: 'Ayesha Fabrics',
          bankName: 'HBL',
          bankAccountId: 'bank_a',
          locationId: BRANCH_A,
          amount: 10000,
          dueDate: '2027-01-15',
          reminderEnabled: true,
        },
        deductImmediately: false,
      },
      mgr
    );
    expect(reg.status).toBe(200);
    expect(reg.data.cheque.accountingState).toBe('pending_account');
    expect(reg.data.cheque.partyAccountDeltaApplied).toBe(0);

    // Customer balance MUST remain 25000 until cleared
    expect(sql.getRows('customers').find((c) => c.id === 'cust_1')?.outstandingBalance).toBe(25000);
    expect(sql.getRows('customer_credit_accounts').find((c) => c.customerId === 'cust_1')?.outstandingBalance).toBe(25000);
    // Zero-amount memo inserted into customer_credit_txs
    const regTxs = sql.getRows('customer_credit_txs').filter((t) => t.customerId === 'cust_1');
    expect(regTxs.length).toBe(1);
    expect(regTxs[0].type).toBe('adjustment');
    expect(regTxs[0].amount).toBe(0);

    // Duplicate chequeNumber rejected (409 or 400 DUPLICATE_CHEQUE)
    const dup = await h.postJson(
      '/api/erp/cheques/register',
      {
        cheque: {
          id: 'chq_pend_dup',
          chequeNumber: 'CHQ-1001',
          type: 'received',
          partyType: 'customer',
          partyId: 'cust_1',
          partyName: 'Ayesha Fabrics',
          locationId: BRANCH_A,
          amount: 5000,
        },
      },
      mgr
    );
    expect(dup.status).toBeGreaterThanOrEqual(400);
    expect(String(dup.data.error || dup.data.code || '')).toMatch(/DUPLICATE_CHEQUE|already/i);

    // Clear the cheque -> AR drops to 15000, bank balance & currentBalance rise to 110000, balanced GL posted
    const clr = await h.postJson(
      '/api/erp/cheques/status',
      { chequeId: 'chq_pend_1', newStatus: 'cleared', bankAccountId: 'bank_a' },
      mgr
    );
    expect(clr.status).toBe(200);
    expect(clr.data.updatedCheque.accountingState).toBe('deducted_on_clear');
    expect(clr.data.updatedCheque.partyAccountDeltaApplied).toBe(10000);
    expect(clr.data.updatedCheque.bankBalanceApplied).toBe(10000);

    expect(sql.getRows('customers').find((c) => c.id === 'cust_1')?.outstandingBalance).toBe(15000);
    const creditAcc = sql.getRows('customer_credit_accounts').find((c) => c.customerId === 'cust_1');
    expect(creditAcc?.outstandingBalance).toBe(15000);
    expect(creditAcc?.totalPaymentsReceived).toBe(10000);

    const bankA = sql.getRows('bank_accounts').find((b) => b.id === 'bank_a');
    expect(bankA?.currentBalance).toBe(110000);
    expect(bankA?.balance).toBe(110000);

    const jeLines = sql.getRows('journal_lines').filter((l) => l.journalEntryId === clr.data.journalEntryId);
    const sumDr = jeLines.reduce((s, l) => s + Number(l.debit || 0), 0);
    const sumCr = jeLines.reduce((s, l) => s + Number(l.credit || 0), 0);
    expect(sumDr).toBe(10000);
    expect(sumCr).toBe(10000);
  });

  it('does NOT double-charge on bounce of pending_account cheque, and exact-reverses deducted_on_issue cheque', async () => {
    const sql = seedFixture();
    const h = await createChequeHarness(sql);
    const acct = tokenFor('accountant', 'all');

    // A: pending_account customer cheque bounced -> AR stays 25000
    await h.postJson(
      '/api/erp/cheques/register',
      {
        cheque: {
          id: 'chq_p_bnc',
          chequeNumber: 'CHQ-PBNC',
          type: 'received',
          partyType: 'customer',
          partyId: 'cust_1',
          partyName: 'Ayesha Fabrics',
          locationId: BRANCH_A,
          amount: 8000,
        },
        deductImmediately: false,
      },
      acct
    );
    const bncPending = await h.postJson(
      '/api/erp/cheques/status',
      { chequeId: 'chq_p_bnc', newStatus: 'bounced', notes: 'Insufficient funds' },
      acct
    );
    expect(bncPending.status).toBe(200);
    expect(sql.getRows('customers').find((c) => c.id === 'cust_1')?.outstandingBalance).toBe(25000);
    expect(sql.getRows('customer_credit_accounts').find((c) => c.customerId === 'cust_1')?.outstandingBalance).toBe(25000);

    // B: deducted_on_issue supplier cheque -> payable drops 40000->28000, paidAmount 10000->22000; bounce restores 40000 / 10000
    const regSup = await h.postJson(
      '/api/erp/cheques/register',
      {
        cheque: {
          id: 'chq_s_ded',
          chequeNumber: 'CHQ-SDED',
          type: 'issued',
          partyType: 'supplier',
          partyId: 'sup_1',
          partyName: 'Chenab Looms',
          locationId: BRANCH_A,
          amount: 12000,
        },
        deductImmediately: true,
      },
      acct
    );
    expect(regSup.status).toBe(200);
    expect(sql.getRows('suppliers').find((s) => s.id === 'sup_1')?.outstandingPayable).toBe(28000);
    expect(sql.getRows('suppliers').find((s) => s.id === 'sup_1')?.paidAmount).toBe(22000);

    const bncSup = await h.postJson(
      '/api/erp/cheques/status',
      { chequeId: 'chq_s_ded', newStatus: 'bounced', notes: 'Signature mismatch' },
      acct
    );
    expect(bncSup.status).toBe(200);
    expect(sql.getRows('suppliers').find((s) => s.id === 'sup_1')?.outstandingPayable).toBe(40000);
    expect(sql.getRows('suppliers').find((s) => s.id === 'sup_1')?.paidAmount).toBe(10000);
    const stx = sql.getRows('supplier_transactions').filter((t) => t.supplierId === 'sup_1');
    expect(stx.some((t) => t.type === 'cheque_bounce_reversal' && Number(t.amount) === 12000)).toBe(true);
  });

  it('handles 3rd-party customer cheque endorsement to supplier without touching business bank balance', async () => {
    const sql = seedFixture();
    const h = await createChequeHarness(sql);
    const mgr = tokenFor('store_manager', BRANCH_A);

    await h.postJson(
      '/api/erp/cheques/register',
      {
        cheque: {
          id: 'chq_3p',
          chequeNumber: 'CHQ-3P-01',
          type: 'received',
          partyType: 'customer',
          partyId: 'cust_1',
          partyName: 'Ayesha Fabrics',
          bankAccountId: 'bank_a',
          locationId: BRANCH_A,
          amount: 7000,
        },
        deductImmediately: false,
      },
      mgr
    );

    const endorse = await h.postJson(
      '/api/erp/cheques/endorse',
      { chequeId: 'chq_3p', supplierId: 'sup_2', deductSupplierImmediately: false, notes: 'Settling yarn bill' },
      mgr
    );
    expect(endorse.status).toBe(200);
    expect(endorse.data.cheque.isThirdPartyEndorsed).toBe(true);
    expect(endorse.data.cheque.endorsedToSupplierId).toBe('sup_2');

    // Cross-branch supplier endorsement blocked
    await h.postJson(
      '/api/erp/cheques/register',
      {
        cheque: {
          id: 'chq_3p_x',
          chequeNumber: 'CHQ-3P-X',
          type: 'received',
          partyType: 'customer',
          partyId: 'cust_1',
          partyName: 'Ayesha Fabrics',
          locationId: BRANCH_A,
          amount: 1000,
        },
      },
      mgr
    );
    const crossEndorse = await h.postJson(
      '/api/erp/cheques/endorse',
      { chequeId: 'chq_3p_x', supplierId: 'sup_b' },
      mgr
    );
    expect(crossEndorse.status).toBe(403);

    // Clear 3rd-party cheque -> settles customer AR (25000->18000) & supplier AP (25000->18000), bank UNCHANGED (100000)
    const clr = await h.postJson(
      '/api/erp/cheques/status',
      { chequeId: 'chq_3p', newStatus: 'cleared', bankAccountId: 'bank_a' },
      mgr
    );
    expect(clr.status).toBe(200);
    expect(sql.getRows('customers').find((c) => c.id === 'cust_1')?.outstandingBalance).toBe(18000);
    expect(sql.getRows('suppliers').find((s) => s.id === 'sup_2')?.outstandingPayable).toBe(18000);
    expect(sql.getRows('suppliers').find((s) => s.id === 'sup_2')?.paidAmount).toBe(12000);
    expect(sql.getRows('bank_accounts').find((b) => b.id === 'bank_a')?.currentBalance).toBe(100000);
    expect(sql.getRows('bank_accounts').find((b) => b.id === 'bank_a')?.balance).toBe(100000);
  });

  it('reverses applied customer/supplier/bank deltas on cheque deletion and keeps pending->cancelled free of GL entries', async () => {
    const sql = seedFixture();
    const h = await createChequeHarness(sql);
    const mgr = tokenFor('store_manager', BRANCH_A);

    // 1. Delete deducted_on_issue customer cheque -> restores customer AR to 25000
    await h.postJson(
      '/api/erp/cheques/register',
      {
        cheque: {
          id: 'chq_del_1',
          chequeNumber: 'CHQ-DEL-1',
          type: 'received',
          partyType: 'customer',
          partyId: 'cust_1',
          partyName: 'Ayesha Fabrics',
          locationId: BRANCH_A,
          amount: 5000,
        },
        deductImmediately: true,
      },
      mgr
    );
    expect(sql.getRows('customers').find((c) => c.id === 'cust_1')?.outstandingBalance).toBe(20000);

    const del = await h.postJson('/api/erp/cheques/delete', { chequeId: 'chq_del_1' }, mgr);
    expect(del.status).toBe(200);
    expect(del.data.revertedPartyDelta).toBe(5000);
    expect(sql.getRows('cheques').some((c) => c.id === 'chq_del_1')).toBe(false);
    expect(sql.getRows('customers').find((c) => c.id === 'cust_1')?.outstandingBalance).toBe(25000);

    // 2. Cashier cannot register or delete cheques
    const cashier = tokenFor('cashier', BRANCH_A);
    const denied = await h.postJson(
      '/api/erp/cheques/register',
      {
        cheque: {
          id: 'chq_cash_no',
          chequeNumber: 'CHQ-NO',
          type: 'received',
          partyType: 'customer',
          partyId: 'cust_1',
          partyName: 'Ayesha Fabrics',
          locationId: BRANCH_A,
          amount: 1000,
        },
      },
      cashier
    );
    expect(denied.status).toBe(403);

    // 3. Cancel pending cheque -> 0 GL entries
    const jeBefore = sql.getRows('journal_entries').length;
    await h.postJson(
      '/api/erp/cheques/register',
      {
        cheque: {
          id: 'chq_can_1',
          chequeNumber: 'CHQ-CAN-1',
          type: 'received',
          partyType: 'customer',
          partyId: 'cust_1',
          partyName: 'Ayesha Fabrics',
          locationId: BRANCH_A,
          amount: 3000,
        },
      },
      mgr
    );
    const cancel = await h.postJson('/api/erp/cheques/status', { chequeId: 'chq_can_1', newStatus: 'cancelled' }, mgr);
    expect(cancel.status).toBe(200);
    expect(sql.getRows('journal_entries').length).toBe(jeBefore);
  });

  it('syncs bank_accounts balance/currentBalance via operational/commit and masks account numbers in cash-treasury', async () => {
    const sql = seedFixture();
    const h = await createChequeHarness(sql);
    const mgr = tokenFor('store_manager', BRANCH_A);

    const commit = await h.postJson(
      '/api/erp/mysql/operational/commit',
      {
        operations: [
          {
            op: 'set',
            collection: 'bankAccounts',
            docId: 'bank_new',
            data: {
              id: 'bank_new',
              bankName: 'Meezan Bank',
              accountNumber: '1234567890125566',
              accountType: 'current',
              branch: 'Main Gulberg',
              currency: 'PKR',
              locationId: BRANCH_A,
              currentBalance: 42000,
            },
          },
        ],
      },
      mgr
    );
    expect(commit.status).toBe(200);
    const row = sql.getRows('bank_accounts').find((b) => b.id === 'bank_new');
    expect(row?.currentBalance).toBe(42000);
    expect(row?.balance).toBe(42000);
    expect(row?.accountName).toBeTruthy();

    const treasury = await h.postJson('/api/erp/query/cash-treasury', {}, mgr);
    expect(treasury.status).toBe(200);
    const meezan = (treasury.data.bankAccounts || []).find((b: any) => b.id === 'bank_new');
    expect(meezan).toBeTruthy();
    expect(meezan.accountNumber).toBeUndefined();
    expect(meezan.accountNumberMasked).toBe('****5566');
    expect(meezan.currentBalance).toBe(42000);
    expect(meezan.balance).toBe(42000);
    // Branch B bank remains hidden from Branch A manager
    expect((treasury.data.bankAccounts || []).some((b: any) => b.id === 'bank_b')).toBe(false);
  });

  it('ships migration_008 consistently across mysqlMigrations, razt_mysql_schema.sql, and offline SQLite bootstrap', async () => {
    expect(SERVER_MYSQL_MIGRATIONS.some((m) => m.version === 'migration_008')).toBe(true);

    const schemaSql = fs.readFileSync(path.resolve(process.cwd(), 'database/razt_mysql_schema.sql'), 'utf8');
    expect(schemaSql).toContain('migration_008');
    expect(schemaSql).toContain('partyAccountDeltaApplied');
    expect(schemaSql).toContain('endorsedToSupplierId');
    expect(schemaSql).toContain('bankBalanceApplied');
    expect(schemaSql).toContain('statusHistory');

    const sqliteBoot = fs.readFileSync(
      path.resolve(process.cwd(), 'offline-sqlite-kit/files/src/server/sqliteBootstrap.ts'),
      'utf8'
    );
    expect(sqliteBoot).toContain('migration_009');
    expect(sqliteBoot).toContain("ensureColumn('cheques', 'partyAccountDeltaApplied'");
    expect(sqliteBoot).toContain("ensureColumn('bank_accounts', 'accountType'");

    const mockConnQueries: string[] = [];
    const mockConn: any = {
      query: async (q: string) => {
        mockConnQueries.push(q);
        if (/GET_LOCK/i.test(q)) return [[{ acquired: 1 }], []];
        if (/RELEASE_LOCK/i.test(q)) return [[{ released: 1 }], []];
        if (/SELECT version FROM/i.test(q)) return [[], []];
        return [[{ affectedRows: 1 }], []];
      },
    };
    const res = await applyServerMysqlMigrations({
      conn: mockConn,
      requestedVersion: 'migration_008',
      actorId: 'test',
    });
    expect(res.appliedVersions).toContain('migration_008');
    expect(mockConnQueries.some((q) => q.includes('partyAccountDeltaApplied'))).toBe(true);
  });
});
