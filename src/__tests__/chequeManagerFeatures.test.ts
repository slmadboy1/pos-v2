import http from 'http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { buildDefaultFiscalPeriod } from '../erp/accountingEngine';
import { hashSecretScrypt, issueSessionTokenForUser } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { SERVER_MYSQL_MIGRATIONS } from '../server/mysqlMigrations';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import type { ChequeRecord, UserRole } from '../types';
import {
  applyReminderAction,
  buildChequeReport,
  buildDepositSlipHtml,
  buildHandoverReceiptHtml,
  buildReminderConfigFromPreset,
  CHEQUE_REPORT_TYPES,
  computeChequeDashboardMetrics,
  computeSnoozeTarget,
  DEFAULT_CHEQUE_MANAGER_SETTINGS,
  findDuplicateCheques,
  getChequeExpiryInfo,
  getChequesNeedingExpiryAutoReminder,
  isReminderDue,
  isReminderMissed,
  parseChequeBackupJson,
  pruneChequeBackups,
  toDateOnlyStr,
  validateChequeAttachment,
} from '../utils/chequeManagerUtils';

const SIGNING_SECRET = 'cheque_manager_features_test_secret_32b!!';
const BRANCH = 'loc_main';
const activeServers: http.Server[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

function tokenFor(role: UserRole) {
  return issueSessionTokenForUser(
    {
      id: `usr_${role}`,
      username: role,
      name: `Test ${role}`,
      role,
      assignedLocationId: role === 'super_admin' || role === 'accountant' ? 'all' : BRANCH,
      sessionVersion: 1,
    },
    SIGNING_SECRET
  );
}

const CHEQUE_COLS = [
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
];

const EXTENDED_COLS: Record<string, string[]> = {
  cheques: CHEQUE_COLS,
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
};

async function makeServerHarness() {
  const mysql = new AcidSqlCluster();
  const pw = hashSecretScrypt('TestPass!123');
  for (const role of ['super_admin', 'accountant', 'cashier'] as UserRole[]) {
    mysql.seedTable('staff_users', [
      {
        id: `usr_${role}`,
        username: role,
        name: `Test ${role}`,
        role,
        assignedLocationId: role === 'super_admin' || role === 'accountant' ? 'all' : BRANCH,
        active: 1,
        sessionVersion: 1,
      },
    ]);
    mysql.seedTable('staff_credentials_private', [
      {
        staffId: `usr_${role}`,
        username: role,
        passwordHash: pw.hash,
        pinHash: '',
        credentialSalt: pw.salt,
      },
    ]);
  }
  mysql.seedTable('locations', [{ id: BRANCH, name: 'Main Branch', code: 'MAIN', type: 'flagship' }]);
  mysql.seedTable('fiscal_periods', [buildDefaultFiscalPeriod(new Date().toISOString().slice(0, 10))]);
  mysql.seedTable('customers', [{ id: 'cust_1', name: 'Ali Textiles', phone: '03001112222', email: '', loyaltyPoints: 0, creditLimit: 50000, outstandingBalance: 10000, totalPurchases: 10000 }]);
  mysql.seedTable('customer_credit_accounts', [
    {
      customerId: 'cust_1',
      customerName: 'Ali Textiles',
      customerPhone: '03001112222',
      creditLimit: 50000,
      creditPeriodDays: 30,
      totalCreditSales: 10000,
      totalPaymentsReceived: 0,
      outstandingBalance: 10000,
      isBlocked: 0,
    },
  ]);
  mysql.seedTable('suppliers', [{ id: 'sup_1', name: 'Khaadi Mills', companyName: 'Khaadi', category: 'fabric', locationId: BRANCH, phone: '03009998888', totalPurchases: 20000, paidAmount: 5000, outstandingPayable: 15000 }]);
  mysql.seedTable('bank_accounts', [{ id: 'bank_1', bankName: 'HBL', accountName: 'HBL Main', accountNumber: '1234567890', accountType: 'current', branch: 'Main', currency: 'PKR', locationId: BRANCH, balance: 50000, currentBalance: 50000 }]);

  const createConn = async () => {
    const conn: any = await mysql.createConnection();
    const origQuery = conn.query.bind(conn);
    conn.query = async (sqlRaw: string, params?: any[]) => {
      const m = String(sqlRaw || '').trim().match(/^SHOW\s+COLUMNS\s+FROM\s+`?([a-zA-Z0-9_]+)`?$/i);
      if (m && EXTENDED_COLS[m[1]]) return [EXTENDED_COLS[m[1]].map((Field) => ({ Field })), []];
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
    createConnection: createConn,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  activeServers.push(server);
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const post = async (route: string, body: any, role: UserRole = 'accountant') => {
    const res = await fetch(`${baseUrl}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenFor(role)}` },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  };

  return { mysql, post };
}

function makeCheque(overrides: Partial<ChequeRecord> = {}): ChequeRecord {
  return {
    id: overrides.id || 'chq_1',
    chequeNumber: overrides.chequeNumber || '100001',
    bankName: overrides.bankName || 'HBL',
    type: overrides.type || 'received',
    partyName: overrides.partyName || 'Ali Textiles',
    partyType: overrides.partyType || 'customer',
    amount: overrides.amount ?? 5000,
    issueDate: overrides.issueDate || '2026-06-01',
    dueDate: overrides.dueDate || '2026-06-15',
    status: overrides.status || 'pending',
    locationId: BRANCH,
    ...overrides,
  };
}

describe('Cheque Manager Utilities (Alarms, Expiry, Dashboard, Reports, Safety)', () => {
  it('dismissing a repeating alarm NEVER completes it; only Done stops it', () => {
    const start = new Date('2026-06-10T09:00:00.000Z');
    const cfg = buildReminderConfigFromPreset({
      dueDate: '2026-06-10',
      preset: 'on_date',
      repeatMode: 'hourly',
      actor: 'Ali',
      nowDate: start,
    });
    const chq = makeCheque({ reminderConfig: cfg, dueDate: '2026-06-10' });
    expect(isReminderDue(chq, new Date('2026-06-10T10:00:00.000Z'))).toBe(true);

    // Dismiss at 10:00 -> still enabled, no completedAt, hides briefly, re-fires at 11:01!
    const dismissed = applyReminderAction({
      config: cfg,
      action: 'dismiss',
      actor: 'Ali',
      nowDate: new Date('2026-06-10T10:00:00.000Z'),
    });
    expect(dismissed.completedAt).toBeUndefined();
    expect(dismissed.enabled).toBe(true);
    expect(isReminderDue({ ...chq, reminderConfig: dismissed }, new Date('2026-06-10T10:15:00.000Z'))).toBe(false);
    expect(isReminderDue({ ...chq, reminderConfig: dismissed }, new Date('2026-06-10T11:05:00.000Z'))).toBe(true);

    // Done permanently stops the alarm
    const done = applyReminderAction({
      config: dismissed,
      action: 'done',
      actor: 'Ali',
      nowDate: new Date('2026-06-10T11:06:00.000Z'),
    });
    expect(done.completedAt).toBeDefined();
    expect(done.enabled).toBe(false);
    expect(isReminderDue({ ...chq, reminderConfig: done }, new Date('2026-06-12T12:00:00.000Z'))).toBe(false);
    expect(done.history.map((h) => h.event)).toEqual(['created', 'dismissed', 'completed']);
  });

  it('computes snooze presets and detects missed reminders', () => {
    const now = new Date('2026-06-10T10:00:00.000Z');
    const snooze10 = Date.parse(computeSnoozeTarget('10m', undefined, now));
    expect(snooze10 - now.getTime()).toBe(10 * 60 * 1000);
    const snooze2h = Date.parse(computeSnoozeTarget('2h', undefined, now));
    expect(snooze2h - now.getTime()).toBe(2 * 60 * 60 * 1000);

    const oldCfg = buildReminderConfigFromPreset({
      dueDate: '2026-06-08',
      preset: 'on_date',
      nowDate: new Date('2026-06-08T09:00:00.000Z'),
    });
    expect(isReminderMissed(makeCheque({ reminderConfig: oldCfg }), now)).toBe(true);
  });

  it('detects validity expiry and auto-schedules daily expiry reminders', () => {
    const now = new Date('2026-06-15T09:00:00.000Z');
    const settings = { ...DEFAULT_CHEQUE_MANAGER_SETTINGS, validityDays: 90, expiryWarningDays: 15, autoExpiryReminders: true };
    const expiringSoon = makeCheque({ id: 'c_exp', issueDate: '2026-03-27', dueDate: '2026-06-18' }); // ~80d old -> 10d left
    const expired = makeCheque({ id: 'c_old', issueDate: '2026-01-01', dueDate: '2026-03-01' });

    expect(getChequeExpiryInfo(expiringSoon, settings, now).state).toBe('expiring_soon');
    expect(getChequeExpiryInfo(expired, settings, now).state).toBe('expired');

    const matches = getChequesNeedingExpiryAutoReminder([expiringSoon, expired], settings, now);
    expect(matches).toHaveLength(1);
    expect(matches[0].cheque.id).toBe('c_exp');
    expect(matches[0].nextConfig.repeatMode).toBe('daily');
    expect(matches[0].nextConfig.isExpiryAuto).toBe(true);
  });

  it('builds dashboard metrics, live duplicate warnings, and all 12 non-accounting reports', () => {
    const now = new Date('2026-06-15T09:00:00.000Z');
    const todayStr = toDateOnlyStr(now);
    const list: ChequeRecord[] = [
      makeCheque({ id: '1', chequeNumber: 'ABC-101', amount: 1000, dueDate: todayStr, status: 'pending' }),
      makeCheque({ id: '2', chequeNumber: 'ABC-102', amount: 2000, dueDate: '2026-06-20', status: 'pending', isThirdPartyEndorsed: true, endorsedToSupplierName: 'Khaadi Mills' }),
      makeCheque({ id: '3', chequeNumber: 'ABC-103', type: 'issued', amount: 3000, dueDate: '2026-06-25', status: 'cleared', bankName: 'MCB' }),
      makeCheque({ id: '4', chequeNumber: 'ABC-104', amount: 500, dueDate: '2026-05-01', status: 'bounced', bankName: 'MCB' }),
      makeCheque({ id: '5', chequeNumber: 'ABC-105', amount: 900, isArchived: true }),
    ];

    const metrics = computeChequeDashboardMetrics(list, DEFAULT_CHEQUE_MANAGER_SETTINGS, now);
    expect(metrics.today.dueToday.count).toBe(1);
    expect(metrics.summary.inHand.count).toBe(1);
    expect(metrics.summary.withParties.count).toBe(1);
    expect(metrics.summary.archivedCount).toBe(1);

    expect(findDuplicateCheques(list, 'abc-101')).toHaveLength(1);
    expect(findDuplicateCheques(list, 'abc-101', '1')).toHaveLength(0);

    expect(CHEQUE_REPORT_TYPES).toHaveLength(12);
    for (const rt of CHEQUE_REPORT_TYPES) {
      const rep = buildChequeReport({ type: rt.id, cheques: list, nowDate: now });
      expect(rep.columns.length).toBeGreaterThanOrEqual(4);
    }
    const bankWise = buildChequeReport({ type: 'bank_wise', cheques: list, nowDate: now });
    expect(bankWise.rows.length).toBe(2);
  });

  it('validates attachments, escapes XSS in printouts, and handles backup retention/restore', () => {
    expect(validateChequeAttachment({ name: 'scan.png', type: 'image/png', size: 1024 }).ok).toBe(true);
    expect(validateChequeAttachment({ name: 'doc.pdf', type: 'application/pdf', size: 5000 }).ok).toBe(true);
    expect(validateChequeAttachment({ name: 'evil.exe', type: 'application/octet-stream', size: 100 }).ok).toBe(false);
    expect(validateChequeAttachment({ name: 'huge.jpg', type: 'image/jpeg', size: 5 * 1024 * 1024 }).ok).toBe(false);

    const xssChq = makeCheque({ partyName: '<script>alert(1)</script>', bankName: 'HBL' });
    const slip = buildDepositSlipHtml({ cheques: [xssChq] });
    expect(slip).not.toContain('<script>alert(1)</script>');
    expect(slip).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    const receipt = buildHandoverReceiptHtml({ cheque: xssChq, recipientName: '<b>Bob</b>' });
    expect(receipt).toContain('&lt;b&gt;Bob&lt;/b&gt;');

    const now = new Date('2026-06-15T00:00:00Z');
    const pruned = pruneChequeBackups(
      [
        { id: 'new', createdAt: '2026-06-10T00:00:00Z', source: 'manual', chequeCount: 1, archivedCount: 0, cheques: [xssChq] },
        { id: 'old', createdAt: '2026-01-01T00:00:00Z', source: 'auto_daily', chequeCount: 1, archivedCount: 0, cheques: [xssChq] },
      ],
      30,
      now
    );
    expect(pruned.map((s) => s.id)).toEqual(['new']);
    expect(parseChequeBackupJson(JSON.stringify({ cheques: [xssChq] }))).toHaveLength(1);
    expect(parseChequeBackupJson('not json')).toBeNull();
  });
});

describe('Cheque Manager Server Endpoints & migration_009 Parity', () => {
  it('includes migration_009 in SERVER_MYSQL_MIGRATIONS', () => {
    const m9 = SERVER_MYSQL_MIGRATIONS.find((m) => m.version === 'migration_009');
    expect(m9).toBeDefined();
    expect(m9?.description).toMatch(/Cheque Manager/i);
  });

  it('registers own vs 3rd-party cheque, endorses, returns to hand with supplier reversal, and runs bulk status', async () => {
    const { mysql, post } = await makeServerHarness();

    // 1. Register 3rd-party received cheque with migration_009 fields
    const reg = await post('/api/erp/cheques/register', {
      cheque: {
        id: 'chq_m9_1',
        chequeNumber: 'M9-001',
        type: 'received',
        partyType: 'customer',
        partyId: 'cust_1',
        partyName: 'Ali Textiles',
        locationId: BRANCH,
        amount: 4000,
        issueDate: '2026-06-01',
        dueDate: '2026-06-20',
        bankName: 'HBL',
        branchName: 'Gulberg Branch',
        accountReference: 'PK12HBL0001',
        isOwnCheque: false,
        originalOwnerName: 'Bilal Traders',
        originalOwnerAccount: '99887766',
        reminderConfig: { enabled: true, preset: '3d_before', scheduledAt: '2026-06-17T09:00:00.000Z', repeatMode: 'daily', history: [] },
        attachments: [{ id: 'att_1', name: 'front.png', mimeType: 'image/png', size: 120, dataUrl: 'data:image/png;base64,AA==', uploadedAt: '2026-06-01T00:00:00.000Z' }],
      },
      deductImmediately: false,
    });
    expect(reg.status).toBe(200);
    expect(reg.data.success).toBe(true);

    // 2. Endorse to supplier with immediate deduction (4000 deducted from 15000 payable -> 11000)
    const end = await post('/api/erp/cheques/endorse', {
      chequeId: 'chq_m9_1',
      supplierId: 'sup_1',
      deductSupplierImmediately: true,
      notes: 'Handed to supplier',
    });
    expect(end.status).toBe(200);
    const supAfterEndorse = mysql.getRows('suppliers')[0];
    expect(Number(supAfterEndorse.outstandingPayable)).toBe(11000);

    // 3. Cashier cannot return endorsed cheque to hand (RBAC 403)
    const denied = await post('/api/erp/cheques/return-to-hand', { chequeId: 'chq_m9_1' }, 'cashier');
    expect(denied.status).toBe(403);

    // 4. Return to Hand reverses supplier payable back to 15000 & clears endorsement flags
    const ret = await post('/api/erp/cheques/return-to-hand', {
      chequeId: 'chq_m9_1',
      notes: 'Supplier returned cheque',
    });
    expect(ret.status).toBe(200);
    expect(ret.data.cheque.isThirdPartyEndorsed).toBe(false);
    expect(ret.data.cheque.status).toBe('pending');
    expect(Number(mysql.getRows('suppliers')[0].outstandingPayable)).toBe(15000);

    // 5. Bulk status update: pending -> on_hold -> deposited
    const reg2 = await post('/api/erp/cheques/register', {
      cheque: {
        id: 'chq_m9_2',
        chequeNumber: 'M9-002',
        type: 'received',
        partyType: 'customer',
        partyId: 'cust_1',
        partyName: 'Ali Textiles',
        locationId: BRANCH,
        amount: 2500,
        issueDate: '2026-06-02',
        dueDate: '2026-06-22',
        bankName: 'MCB',
      },
    });
    expect(reg2.status).toBe(200);

    const bulkHold = await post('/api/erp/cheques/bulk-status', {
      chequeIds: ['chq_m9_1', 'chq_m9_2'],
      newStatus: 'on_hold',
      notes: 'Hold for verification',
    });
    expect(bulkHold.status).toBe(200);
    expect(bulkHold.data.updatedCount).toBe(2);

    const bulkPresented = await post('/api/erp/cheques/bulk-status', {
      chequeIds: ['chq_m9_1', 'chq_m9_2'],
      newStatus: 'presented',
    });
    expect(bulkPresented.status).toBe(200);
    expect(bulkPresented.data.updatedCount).toBe(2);

    // 6. Verify operational commit persists reminderConfig & attachments JSON safely
    const opCommit = await post('/api/erp/mysql/operational/commit', {
      operations: [
        {
          op: 'set',
          collection: 'cheques',
          docId: 'chq_m9_1',
          data: {
            notes: 'Updated note',
            isArchived: true,
            archivedAt: '2026-06-15T10:00:00.000Z',
            reminderConfig: { enabled: false, preset: 'on_date', scheduledAt: '2026-06-20T09:00:00.000Z', repeatMode: 'none', completedAt: '2026-06-15T10:00:00.000Z', history: [] },
          },
        },
      ],
    });
    expect(opCommit.status).toBe(200);
    const saved = mysql.getRows('cheques').find((c: any) => c.id === 'chq_m9_1');
    expect(saved?.notes).toBe('Updated note');
    expect(Number(saved.isArchived)).toBe(1);
    expect(String(saved.reminderConfigJson)).toContain('completedAt');

    // 7. Extended status transition: marked replaced is finalized
    const repStatus = await post('/api/erp/cheques/status', {
      chequeId: 'chq_m9_2',
      newStatus: 'replaced',
      notes: 'Replaced with new cheque',
    });
    expect(repStatus.status).toBe(200);
    const afterFinal = await post('/api/erp/cheques/status', {
      chequeId: 'chq_m9_2',
      newStatus: 'cleared',
      bankAccountId: 'bank_1',
    });
    expect(afterFinal.status).toBeGreaterThanOrEqual(400);
  });
});
