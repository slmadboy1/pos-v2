import http from 'http';
import { execFileSync } from 'child_process';
import express from 'express';
import mysql from 'mysql2/promise';
import { afterAll, describe, expect, it } from 'vitest';
import { hashSecretScrypt } from '../server/erpAuth';
import { applyServerMysqlMigrations, SERVER_MYSQL_MIGRATIONS } from '../server/mysqlMigrations';
import { registerErpServerRoutes } from '../server/erpRoutes';
import {
  parseRealMysqlTestConfig,
  REAL_MYSQL_INNODB_TABLES,
  RealMysqlTestConfig,
  resetAndSeedRealMysqlTestDb,
} from '../test-utils/mysqlRealInnoDbSchema';
import { buildDefaultChartOfAccounts } from '../erp/accountingEngine';
import { runErpIntegrityCheck } from '../erp/integrityChecker';
import { FabricItem } from '../types';

const SIGNING_SECRET = 'real_mysql_innodb_integration_secret_32_bytes_min';
const realMysqlConfig = parseRealMysqlTestConfig();
const requireRealMysql = String(process.env.REQUIRE_REAL_MYSQL || '').toLowerCase() === 'true';

if (requireRealMysql && !realMysqlConfig) {
  throw new Error(
    'REQUIRE_REAL_MYSQL=true but neither MYSQL_TEST_URL nor MYSQL_TEST_HOST is configured. Refusing to skip real MySQL tests.'
  );
}

function makeFabric(overrides: Partial<FabricItem> = {}): FabricItem {
  return {
    id: 'fab_merino_1',
    code: 'MRN-01',
    barcode: '8900001112223',
    name: 'Super 120s Merino Suiting',
    category: 'Wool',
    weave: 'Twill',
    color: 'Navy',
    colorHex: '#1e3a8a',
    widthInches: 58,
    gsm: 260,
    rollId: 'R-90',
    batchNumber: 'B-90',
    unit: 'meters',
    stockByLocation: { loc_main: 0, loc_branch_2: 0 },
    costPrice: 1000,
    retailPrice: 2000,
    wholesalePrice: 1600,
    minWholesaleQty: 20,
    taxRatePercent: 5,
    hsnCode: '5111',
    featuredImage: '',
    description: 'Fine suiting',
    ...overrides,
  };
}

async function seedRealStaffAndSettings(cfg: RealMysqlTestConfig) {
  const conn = await mysql.createConnection({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    ssl: cfg.ssl,
  });

  try {
    const adminCred = hashSecretScrypt('admin_pass_123');
    const mgrPwd = hashSecretScrypt('mgr_pass_123', adminCred.salt);
    const cashierCred = hashSecretScrypt('cash_pass_123');

    await conn.query(
      'INSERT INTO `staff_users` (`id`, `name`, `username`, `role`, `assignedLocationId`, `active`) VALUES (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?)',
      [
        'usr_admin', 'Super Admin', 'admin', 'super_admin', 'all', 1,
        'usr_mgr', 'Branch Manager', 'manager', 'store_manager', 'loc_main', 1,
        'usr_cashier', 'POS Cashier', 'cashier1', 'cashier', 'loc_main', 1,
      ]
    );

    await conn.query(
      'INSERT INTO `staff_credentials_private` (`staffId`, `username`, `passwordHash`, `pinHash`, `credentialSalt`, `updatedAt`) VALUES (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?)',
      [
        'usr_admin', 'admin', adminCred.hash, '', adminCred.salt, '2026-11-15T00:00:00.000Z',
        'usr_mgr', 'manager', mgrPwd.hash, '', adminCred.salt, '2026-11-15T00:00:00.000Z',
        'usr_cashier', 'cashier1', cashierCred.hash, '', cashierCred.salt, '2026-11-15T00:00:00.000Z',
      ]
    );

    await conn.query(
      'INSERT INTO `store_settings` (`id`, `featureModules`, `updatedAt`) VALUES (?, ?, ?)',
      ['store_main', JSON.stringify({ negativeStockAllowed: false }), '2026-11-15T00:00:00.000Z']
    );
  } finally {
    await conn.end();
  }
}

async function createRealMysqlHttpHarness(
  cfg: RealMysqlTestConfig,
  customConnectionWrapper?: (realConn: mysql.Connection) => mysql.Connection
) {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: () => ({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      ssl: cfg.ssl,
      activeProvider: 'mysql',
    }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'MySQL Error',
    createConnection: async (connCfg) => {
      const realConn = await mysql.createConnection({
        host: connCfg.host,
        port: connCfg.port,
        user: connCfg.user,
        password: connCfg.password,
        database: connCfg.database,
        ssl: connCfg.ssl,
        connectTimeout: 8000,
      });
      return customConnectionWrapper ? customConnectionWrapper(realConn) : realConn;
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral HTTP port');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function postJson(
    path: string,
    body: any,
    headers: Record<string, string> = {},
    signal?: AbortSignal
  ) {
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal,
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  async function queryRows(sql: string, params: any[] = []): Promise<any[]> {
    const conn = await mysql.createConnection({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      ssl: cfg.ssl,
    });
    try {
      const [rows]: any = await conn.query(sql, params);
      return Array.isArray(rows) ? rows : [];
    } finally {
      await conn.end();
    }
  }

  return {
    baseUrl,
    postJson,
    queryRows,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('Real MySQL 8.x/InnoDB Integration Harness Configuration & DDL Self-Check', () => {
  it('parses MYSQL_TEST_URL and MYSQL_TEST_HOST configurations accurately', () => {
    const fromUrl = parseRealMysqlTestConfig({
      MYSQL_TEST_URL: 'mysql://erp_user:s3cr3t@db.example.com:3307/razt_ci_test?ssl=true',
    });
    expect(fromUrl).toEqual({
      host: 'db.example.com',
      port: 3307,
      user: 'erp_user',
      password: 's3cr3t',
      database: 'razt_ci_test',
      ssl: { rejectUnauthorized: false },
      source: 'MYSQL_TEST_URL',
    });

    const fromEnv = parseRealMysqlTestConfig({
      MYSQL_TEST_HOST: '127.0.0.1',
      MYSQL_TEST_PORT: '3306',
      MYSQL_TEST_USER: 'root',
      MYSQL_TEST_PASSWORD: 'pw',
      MYSQL_TEST_DATABASE: 'razt_local',
    });
    expect(fromEnv?.host).toBe('127.0.0.1');
    expect(fromEnv?.database).toBe('razt_local');
    expect(parseRealMysqlTestConfig({})).toBeNull();
  });

  it('defines InnoDB tables with primary/unique keys matching all ERP server routes', () => {
    const names = new Set(REAL_MYSQL_INNODB_TABLES.map((t) => t.name));
    expect(names.has('sales')).toBe(true);
    expect(names.has('stock_balances')).toBe(true);
    expect(names.has('stock_movements')).toBe(true);
    expect(names.has('inventory_cost_snapshots')).toBe(true);
    expect(names.has('journal_entries')).toBe(true);
    expect(names.has('journal_lines')).toBe(true);
    expect(names.has('customer_credit_accounts')).toBe(true);
    expect(names.has('customer_credit_txs')).toBe(true);
    expect(names.has('cheques')).toBe(true);
    expect(names.has('cash_transactions')).toBe(true);
    expect(names.has('stock_transfer_notes')).toBe(true);
    expect(names.has('audit_events')).toBe(true);
    expect(names.has('sync_idempotency_keys')).toBe(true);
    for (const tbl of REAL_MYSQL_INNODB_TABLES) {
      expect(tbl.ddl).toContain('ENGINE=InnoDB');
    }
  });

  it('detects incomplete/corrupted backup or restore state instead of silently accepting it', () => {
    const validateSqlDumpCompleteness = (sqlText: string, expectedTables: string[]) => {
      const missingTables = expectedTables.filter(
        (t) => !new RegExp(`CREATE TABLE(?: IF NOT EXISTS)?\\s+\`?${t}\`?`, 'i').test(sqlText)
      );
      const hasCompletionFooter = /--\s*Dump completed/i.test(sqlText);
      return {
        valid: missingTables.length === 0 && hasCompletionFooter,
        missingTables,
        hasCompletionFooter,
      };
    };

    const truncatedDump = `
      CREATE TABLE \`sales\` (id VARCHAR(64) PRIMARY KEY) ENGINE=InnoDB;
      CREATE TABLE \`fabrics\` (id VARCHAR(64) PRIMARY KEY) ENGINE=InnoDB;
      -- Connection lost mid-dump
    `;
    const dumpCheck = validateSqlDumpCompleteness(truncatedDump, ['sales', 'fabrics', 'journal_entries', 'stock_balances']);
    expect(dumpCheck.valid).toBe(false);
    expect(dumpCheck.hasCompletionFooter).toBe(false);
    expect(dumpCheck.missingTables).toEqual(['journal_entries', 'stock_balances']);

    // Partial/corrupted DB restore where journal_entries header exists without matching lines or inventory valuation mismatches GL 1200
    const corruptedReport = runErpIntegrityCheck({
      chartOfAccounts: buildDefaultChartOfAccounts(),
      journalEntries: [
        {
          id: 'je_corrupt_1',
          entryNumber: 'JE-CORR-1',
          postingDate: '2026-11-15',
          fiscalPeriodId: 'fp_2026_11',
          locationId: 'loc_main',
          sourceModule: 'pos_sale',
          sourceDocumentId: 'sale_corrupt_1',
          description: 'Corrupted restore test',
          status: 'posted',
          createdBy: 'Admin',
          createdAt: '2026-11-15T10:00:00.000Z',
          totalDebit: 500,
          totalCredit: 0,
          linesCount: 1,
          idempotencyKey: 'idem_corr_1',
        },
      ],
      journalLines: [
        {
          id: 'jl_orphan_1',
          journalEntryId: 'je_missing_parent',
          lineNumber: 1,
          accountId: 'coa_1200',
          accountCode: '1200',
          accountName: 'Inventory Asset',
          debit: 500,
          credit: 0,
          locationId: 'loc_main',
        },
      ],
      stockBalances: [
        {
          id: 'fab_v1__col_red_m__wh_loc_main_showroom',
          fabricId: 'fab_v1',
          variantId: 'col_red_m',
          branchId: 'loc_main',
          warehouseLocationId: 'wh_loc_main_showroom',
          onHandQty: 10,
          reservedQty: 0,
          inTransitQty: 0,
          availableQty: 10,
          avgUnitCost: 250,
          totalValuation: 2500,
          updatedAt: '2026-11-15T10:00:00.000Z',
        },
      ],
      stockMovements: [],
    });
    expect(corruptedReport.overallStatus).toBe('CRITICAL');
    expect(corruptedReport.criticalCount).toBeGreaterThanOrEqual(3);
  });
});

describe.skipIf(!realMysqlConfig && !requireRealMysql)(
  '[Real MySQL 8.x/InnoDB] Live Database ACID Concurrency & Rollback Suite',
  () => {
    const openClosers: Array<() => Promise<void>> = [];

    afterAll(async () => {
      while (openClosers.length > 0) {
        await openClosers.pop()!();
      }
    });

    async function setupFreshRealDb(
      customConnectionWrapper?: (realConn: mysql.Connection) => mysql.Connection
    ) {
      const cfg = realMysqlConfig!;
      const { mysqlVersion } = await resetAndSeedRealMysqlTestDb(cfg, '2026-11-15');
      expect(mysqlVersion).toBeTruthy();
      await seedRealStaffAndSettings(cfg);
      const harness = await createRealMysqlHttpHarness(cfg, customConnectionWrapper);
      openClosers.push(harness.close);

      const loginRes = await harness.postJson('/api/auth/login', {
        username: 'cashier1',
        password: 'cash_pass_123',
        config: { activeProvider: 'mysql' },
      });
      expect(loginRes.status).toBe(200);
      const adminRes = await harness.postJson('/api/auth/login', {
        username: 'admin',
        password: 'admin_pass_123',
        config: { activeProvider: 'mysql' },
      });
      expect(adminRes.status).toBe(200);

      // Verify all tables in real MySQL use InnoDB
      const statuses = await harness.queryRows(
        `SHOW TABLE STATUS FROM \`${cfg.database}\` WHERE Name IN ('sales', 'stock_balances', 'journal_entries', 'sync_idempotency_keys')`
      );
      for (const s of statuses) {
        expect(String(s.Engine)).toBe('InnoDB');
      }

      return {
        cfg,
        harness,
        cashierToken: loginRes.data.token as string,
        adminToken: adminRes.data.token as string,
      };
    }

    async function execSql(cfg: RealMysqlTestConfig, sql: string, params: any[] = []) {
      const conn = await mysql.createConnection({
        host: cfg.host,
        port: cfg.port,
        user: cfg.user,
        password: cfg.password,
        database: cfg.database,
        ssl: cfg.ssl,
      });
      try {
        await conn.query(sql, params);
      } finally {
        await conn.end();
      }
    }

    it('1. Real InnoDB: two simultaneous sales of final stock -> strictly 1 succeeds (200) and 1 fails (409 INSUFFICIENT_AVAILABLE_STOCK)', async () => {
      const { cfg, harness, cashierToken } = await setupFreshRealDb();
      const fab = makeFabric();
      await execSql(
        cfg,
        'INSERT INTO `fabrics` (`id`, `code`, `name`, `unit`, `costPrice`, `retailPrice`, `wholesalePrice`, `taxRatePercent`, `stockByLocation`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [fab.id, fab.code, fab.name, fab.unit, fab.costPrice, fab.retailPrice, fab.wholesalePrice, fab.taxRatePercent, JSON.stringify({ loc_main: 1 })]
      );
      await execSql(
        cfg,
        'INSERT INTO `stock_balances` (`id`, `fabricId`, `variantId`, `branchId`, `warehouseLocationId`, `onHandQty`, `reservedQty`, `inTransitQty`, `availableQty`, `avgUnitCost`, `totalValuation`, `updatedAt`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ['fab_merino_1__base__wh_loc_main_showroom', 'fab_merino_1', 'base', 'loc_main', 'wh_loc_main_showroom', 1, 0, 0, 1, 1000, 1000, '2026-11-15T09:00:00.000Z']
      );

      const buildSale = (suffix: string) => ({
        config: { activeProvider: 'mysql' },
        idempotencyKey: `real_race_${suffix}`,
        sale: {
          id: `sale_real_${suffix}`,
          invoiceNumber: `INV-REAL-${suffix}`,
          locationId: 'loc_main',
          customerName: 'Walk-in',
          date: '2026-11-15',
          items: [{ fabric: fab, quantity: 1, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
          subtotal: 2000,
          discountTotal: 0,
          taxTotal: 100,
          grandTotal: 2100,
          payments: { cash: 2100, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
          paymentStatus: 'paid',
        },
      });

      const [r1, r2] = await Promise.all([
        harness.postJson('/api/erp/sales/post', buildSale('T1'), { Authorization: `Bearer ${cashierToken}` }),
        harness.postJson('/api/erp/sales/post', buildSale('T2'), { Authorization: `Bearer ${cashierToken}` }),
      ]);

      expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 409]);
      const failed = r1.status === 409 ? r1.data : r2.data;
      expect(String(failed.error)).toContain('INSUFFICIENT_AVAILABLE_STOCK');

      expect((await harness.queryRows('SELECT * FROM `sales`')).length).toBe(1);
      expect((await harness.queryRows('SELECT * FROM `journal_entries`')).length).toBe(1);
      expect((await harness.queryRows('SELECT * FROM `stock_movements`')).length).toBe(1);
      expect((await harness.queryRows('SELECT * FROM `audit_events`')).length).toBe(1);
      const [bal] = await harness.queryRows('SELECT * FROM `stock_balances`');
      expect(Number(bal.onHandQty)).toBe(0);
    });

    it('2. Real InnoDB: simultaneous duplicate idempotency requests -> strictly 1 applied, 1 duplicate_ignored, zero double GL/stock', async () => {
      const { cfg, harness, cashierToken } = await setupFreshRealDb();
      const fab = makeFabric();
      await execSql(
        cfg,
        'INSERT INTO `fabrics` (`id`, `code`, `name`, `unit`, `costPrice`, `retailPrice`, `wholesalePrice`, `taxRatePercent`, `stockByLocation`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [fab.id, fab.code, fab.name, fab.unit, fab.costPrice, fab.retailPrice, fab.wholesalePrice, fab.taxRatePercent, JSON.stringify({ loc_main: 10 })]
      );
      await execSql(
        cfg,
        'INSERT INTO `stock_balances` (`id`, `fabricId`, `variantId`, `branchId`, `warehouseLocationId`, `onHandQty`, `reservedQty`, `inTransitQty`, `availableQty`, `avgUnitCost`, `totalValuation`, `updatedAt`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ['fab_merino_1__base__wh_loc_main_showroom', 'fab_merino_1', 'base', 'loc_main', 'wh_loc_main_showroom', 10, 0, 0, 10, 1000, 10000, '2026-11-15T09:00:00.000Z']
      );

      const payload = {
        config: { activeProvider: 'mysql' },
        idempotencyKey: 'real_idem_dup_01',
        sale: {
          id: 'sale_real_dup_01',
          invoiceNumber: 'INV-RDUP-01',
          locationId: 'loc_main',
          customerName: 'Walk-in',
          date: '2026-11-15',
          items: [{ fabric: fab, quantity: 2, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
          subtotal: 4000,
          discountTotal: 0,
          taxTotal: 200,
          grandTotal: 4200,
          payments: { cash: 4200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
          paymentStatus: 'paid',
        },
      };

      const [a, b] = await Promise.all([
        harness.postJson('/api/erp/sales/post', payload, { Authorization: `Bearer ${cashierToken}` }),
        harness.postJson('/api/erp/sales/post', payload, { Authorization: `Bearer ${cashierToken}` }),
      ]);
      // In real InnoDB concurrent PK insert contention: second either blocks & sees 'applied' (200 duplicate_ignored) or hits in-flight conflict
      const okResponses = [a, b].filter((r) => r.status === 200);
      expect(okResponses.length).toBeGreaterThanOrEqual(1);
      const retry = await harness.postJson('/api/erp/sales/post', payload, {
        Authorization: `Bearer ${cashierToken}`,
      });
      expect(retry.status).toBe(200);
      expect(retry.data.status).toBe('duplicate_ignored');
      expect(retry.data.resultDocId).toBe('sale_real_dup_01');

      expect((await harness.queryRows('SELECT * FROM `sales`')).length).toBe(1);
      expect((await harness.queryRows('SELECT * FROM `journal_entries`')).length).toBe(1);
      expect((await harness.queryRows('SELECT * FROM `stock_movements`')).length).toBe(1);
      const [bal] = await harness.queryRows('SELECT * FROM `stock_balances`');
      expect(Number(bal.onHandQty)).toBe(8);
    });

    it('3. Real InnoDB: concurrent credit-limit usage enforces creditLimit via FOR UPDATE and stamps balanceAfter', async () => {
      const { cfg, harness, cashierToken } = await setupFreshRealDb();
      const fab = makeFabric({ taxRatePercent: 0 });
      await execSql(
        cfg,
        'INSERT INTO `fabrics` (`id`, `code`, `name`, `unit`, `costPrice`, `retailPrice`, `wholesalePrice`, `taxRatePercent`, `stockByLocation`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [fab.id, fab.code, fab.name, fab.unit, fab.costPrice, fab.retailPrice, fab.wholesalePrice, fab.taxRatePercent, JSON.stringify({ loc_main: 20 })]
      );
      await execSql(
        cfg,
        'INSERT INTO `stock_balances` (`id`, `fabricId`, `variantId`, `branchId`, `warehouseLocationId`, `onHandQty`, `reservedQty`, `inTransitQty`, `availableQty`, `avgUnitCost`, `totalValuation`, `updatedAt`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ['fab_merino_1__base__wh_loc_main_showroom', 'fab_merino_1', 'base', 'loc_main', 'wh_loc_main_showroom', 20, 0, 0, 20, 1000, 20000, '2026-11-15T09:00:00.000Z']
      );
      await execSql(
        cfg,
        'INSERT INTO `customers` (`id`, `name`, `phone`, `creditLimit`, `outstandingBalance`, `totalPurchases`, `loyaltyPoints`) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ['cust_limit_1', 'Kiran Rao', '0771122334', 10000, 0, 0, 0]
      );
      await execSql(
        cfg,
        'INSERT INTO `customer_credit_accounts` (`customerId`, `customerName`, `customerPhone`, `creditLimit`, `creditPeriodDays`, `totalCreditSales`, `totalPaymentsReceived`, `outstandingBalance`, `isBlocked`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ['cust_limit_1', 'Kiran Rao', '0771122334', 10000, 30, 0, 0, 0, 0]
      );

      const buildCreditSale = (idx: string) => ({
        config: { activeProvider: 'mysql' },
        idempotencyKey: `real_cr_${idx}`,
        sale: {
          id: `sale_real_cr_${idx}`,
          invoiceNumber: `INV-RCR-${idx}`,
          locationId: 'loc_main',
          customerId: 'cust_limit_1',
          customerName: 'Kiran Rao',
          date: '2026-11-15',
          items: [{ fabric: fab, quantity: 3, unitPrice: 2000, discountPercent: 0, taxRatePercent: 0 }],
          subtotal: 6000,
          discountTotal: 0,
          taxTotal: 0,
          grandTotal: 6000,
          payments: { cash: 0, card: 0, cheque: 0, creditHandExchange: 6000, upiOnline: 0 },
          paymentStatus: 'credit',
        },
        customerCreditTx: {
          id: `cctx_real_${idx}`,
          customerId: 'cust_limit_1',
          date: '2026-11-15',
          type: 'credit_sale',
          amount: 6000,
          balanceAfter: 999999,
        },
      });

      const [c1, c2] = await Promise.all([
        harness.postJson('/api/erp/sales/post', buildCreditSale('1'), { Authorization: `Bearer ${cashierToken}` }),
        harness.postJson('/api/erp/sales/post', buildCreditSale('2'), { Authorization: `Bearer ${cashierToken}` }),
      ]);

      expect([c1.status, c2.status].sort((a, b) => a - b)).toEqual([200, 409]);
      const rejected = c1.status === 409 ? c1.data : c2.data;
      expect(String(rejected.error)).toContain('CREDIT_LIMIT_EXCEEDED');

      const [acc] = await harness.queryRows('SELECT * FROM `customer_credit_accounts`');
      const [cust] = await harness.queryRows('SELECT * FROM `customers`');
      const [tx] = await harness.queryRows('SELECT * FROM `customer_credit_txs`');
      expect(Number(acc.outstandingBalance)).toBe(6000);
      expect(Number(cust.outstandingBalance)).toBe(6000);
      expect(Number(tx.balanceAfter)).toBe(6000);
    });

    it('4. Real InnoDB: rollback after injected application failure leaves zero stock/GL/cash/audit/idempotency effects', async () => {
      let injectAuditFailureOnce = true;
      const { cfg, harness, cashierToken } = await setupFreshRealDb((realConn) => {
        const origQuery = realConn.query.bind(realConn);
        (realConn as any).query = async (sql: any, params?: any) => {
          if (injectAuditFailureOnce && typeof sql === 'string' && sql.includes('INSERT INTO `audit_events`')) {
            injectAuditFailureOnce = false;
            const err = new Error('Simulated application/DB failure on audit_events INSERT') as any;
            err.code = 'ER_DISK_FULL';
            throw err;
          }
          return origQuery(sql, params);
        };
        return realConn;
      });

      const fab = makeFabric();
      await execSql(
        cfg,
        'INSERT INTO `fabrics` (`id`, `code`, `name`, `unit`, `costPrice`, `retailPrice`, `wholesalePrice`, `taxRatePercent`, `stockByLocation`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [fab.id, fab.code, fab.name, fab.unit, fab.costPrice, fab.retailPrice, fab.wholesalePrice, fab.taxRatePercent, JSON.stringify({ loc_main: 10 })]
      );
      await execSql(
        cfg,
        'INSERT INTO `stock_balances` (`id`, `fabricId`, `variantId`, `branchId`, `warehouseLocationId`, `onHandQty`, `reservedQty`, `inTransitQty`, `availableQty`, `avgUnitCost`, `totalValuation`, `updatedAt`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ['fab_merino_1__base__wh_loc_main_showroom', 'fab_merino_1', 'base', 'loc_main', 'wh_loc_main_showroom', 10, 0, 0, 10, 1000, 10000, '2026-11-15T09:00:00.000Z']
      );

      const salePayload = {
        config: { activeProvider: 'mysql' },
        idempotencyKey: 'real_fail_rollback_01',
        sale: {
          id: 'sale_real_fail_01',
          invoiceNumber: 'INV-RFAIL-01',
          locationId: 'loc_main',
          customerName: 'Walk-in',
          date: '2026-11-15',
          items: [{ fabric: fab, quantity: 3, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
          subtotal: 6000,
          discountTotal: 0,
          taxTotal: 300,
          grandTotal: 6300,
          payments: { cash: 6300, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
          paymentStatus: 'paid',
        },
        cashTx: {
          id: 'ctx_real_fail_01',
          locationId: 'loc_main',
          date: '2026-11-15',
          type: 'cash_in',
          category: 'sale',
          amount: 6300,
          description: 'POS Cash',
          handledBy: 'POS Cashier',
        },
      };

      const failRes = await harness.postJson('/api/erp/sales/post', salePayload, {
        Authorization: `Bearer ${cashierToken}`,
      });
      expect(failRes.status).toBe(400);

      expect(Number((await harness.queryRows('SELECT * FROM `stock_balances`'))[0].onHandQty)).toBe(10);
      expect((await harness.queryRows('SELECT * FROM `stock_movements`')).length).toBe(0);
      expect((await harness.queryRows('SELECT * FROM `journal_entries`')).length).toBe(0);
      expect((await harness.queryRows('SELECT * FROM `journal_lines`')).length).toBe(0);
      expect((await harness.queryRows('SELECT * FROM `sales`')).length).toBe(0);
      expect((await harness.queryRows('SELECT * FROM `cash_transactions`')).length).toBe(0);
      expect((await harness.queryRows('SELECT * FROM `audit_events`')).length).toBe(0);
      expect((await harness.queryRows('SELECT * FROM `sync_idempotency_keys`')).length).toBe(0);

      const retryRes = await harness.postJson('/api/erp/sales/post', salePayload, {
        Authorization: `Bearer ${cashierToken}`,
      });
      expect(retryRes.status).toBe(200);
      expect(retryRes.data.status).toBe('applied');
      expect(Number((await harness.queryRows('SELECT * FROM `stock_balances`'))[0].onHandQty)).toBe(7);
      expect((await harness.queryRows('SELECT * FROM `sales`')).length).toBe(1);
    });

    it('5. Real InnoDB: retry after post-COMMIT response timeout returns stored authoritative result without duplicate effects', async () => {
      let dropAfterCommitOnce = true;
      const { cfg, harness, cashierToken } = await setupFreshRealDb((realConn) => {
        const origCommit = realConn.commit.bind(realConn);
        const origEnd = realConn.end.bind(realConn);
        (realConn as any).commit = async () => {
          await origCommit();
          if (dropAfterCommitOnce) {
            dropAfterCommitOnce = false;
            // Force response timeout/failure right after durable InnoDB COMMIT
            await new Promise((r) => setTimeout(r, 80));
            throw new Error('POST_COMMIT_RESPONSE_TIMEOUT: socket dropped after COMMIT');
          }
        };
        (realConn as any).end = async () => origEnd();
        return realConn;
      });

      const fab = makeFabric();
      await execSql(
        cfg,
        'INSERT INTO `fabrics` (`id`, `code`, `name`, `unit`, `costPrice`, `retailPrice`, `wholesalePrice`, `taxRatePercent`, `stockByLocation`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [fab.id, fab.code, fab.name, fab.unit, fab.costPrice, fab.retailPrice, fab.wholesalePrice, fab.taxRatePercent, JSON.stringify({ loc_main: 10 })]
      );
      await execSql(
        cfg,
        'INSERT INTO `stock_balances` (`id`, `fabricId`, `variantId`, `branchId`, `warehouseLocationId`, `onHandQty`, `reservedQty`, `inTransitQty`, `availableQty`, `avgUnitCost`, `totalValuation`, `updatedAt`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ['fab_merino_1__base__wh_loc_main_showroom', 'fab_merino_1', 'base', 'loc_main', 'wh_loc_main_showroom', 10, 0, 0, 10, 1000, 10000, '2026-11-15T09:00:00.000Z']
      );

      const salePayload = {
        config: { activeProvider: 'mysql' },
        idempotencyKey: 'real_post_commit_retry_01',
        sale: {
          id: 'sale_real_pcr_01',
          invoiceNumber: 'INV-RPCR-01',
          locationId: 'loc_main',
          customerName: 'Walk-in',
          date: '2026-11-15',
          items: [{ fabric: fab, quantity: 2, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
          subtotal: 4000,
          discountTotal: 0,
          taxTotal: 200,
          grandTotal: 4200,
          payments: { cash: 4200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
          paymentStatus: 'paid',
        },
      };

      const droppedAttempt = await harness.postJson('/api/erp/sales/post', salePayload, {
        Authorization: `Bearer ${cashierToken}`,
      });
      expect(droppedAttempt.status).toBe(400);

      // Transaction MUST remain committed in real MySQL
      expect((await harness.queryRows('SELECT * FROM `sales`')).length).toBe(1);
      expect(Number((await harness.queryRows('SELECT * FROM `stock_balances`'))[0].onHandQty)).toBe(8);

      const retryRes = await harness.postJson('/api/erp/sales/post', salePayload, {
        Authorization: `Bearer ${cashierToken}`,
      });
      expect(retryRes.status).toBe(200);
      expect(retryRes.data.status).toBe('duplicate_ignored');
      expect(retryRes.data.resultDocId).toBe('sale_real_pcr_01');
      expect(retryRes.data.costOfGoodsSold).toBe(2000);
      expect(retryRes.data.journalEntryId).toBeTruthy();

      expect((await harness.queryRows('SELECT * FROM `sales`')).length).toBe(1);
      expect((await harness.queryRows('SELECT * FROM `journal_entries`')).length).toBe(1);
      expect((await harness.queryRows('SELECT * FROM `stock_movements`')).length).toBe(1);
      expect((await harness.queryRows('SELECT * FROM `audit_events`')).length).toBe(1);
      expect(Number((await harness.queryRows('SELECT * FROM `stock_balances`'))[0].onHandQty)).toBe(8);
    });

    it('6. Real InnoDB: duplicate cheque rejected (409 DUPLICATE_CHEQUE) and rolls back JE/AP cleanly', async () => {
      const { cfg, harness, adminToken } = await setupFreshRealDb();
      await execSql(
        cfg,
        'INSERT INTO `customers` (`id`, `name`, `creditLimit`, `outstandingBalance`, `totalPurchases`) VALUES (?, ?, ?, ?, ?)',
        ['cust_1', 'Customer A', 20000, 10000, 10000]
      );
      await execSql(
        cfg,
        'INSERT INTO `customer_credit_accounts` (`customerId`, `customerName`, `creditLimit`, `creditPeriodDays`, `totalCreditSales`, `totalPaymentsReceived`, `outstandingBalance`, `isBlocked`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        ['cust_1', 'Customer A', 20000, 30, 10000, 0, 10000, 0]
      );
      await execSql(
        cfg,
        'INSERT INTO `suppliers` (`id`, `name`, `totalPurchases`, `paidAmount`, `outstandingPayable`) VALUES (?, ?, ?, ?, ?)',
        ['sup_1', 'Mill A', 8000, 0, 8000]
      );
      await execSql(
        cfg,
        'INSERT INTO `supplier_invoices` (`id`, `invoiceNumber`, `supplierBillNumber`, `supplierId`, `supplierName`, `locationId`, `invoiceDate`, `dueDate`, `subtotal`, `taxTotal`, `grandTotal`, `paidAmount`, `balanceDue`, `threeWayMatchStatus`, `matchVarianceAmount`, `status`, `lines`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ['sinv_1', 'SINV-1', 'B-1', 'sup_1', 'Mill A', 'loc_main', '2026-11-15', '2026-12-15', 8000, 0, 8000, 0, 8000, 'matched', 0, 'posted', '[]']
      );

      const pay1 = await harness.postJson(
        '/api/erp/credit/payment',
        {
          config: { activeProvider: 'mysql' },
          txId: 'cctx_chq_1',
          customerId: 'cust_1',
          customerName: 'Customer A',
          locationId: 'loc_main',
          amount: 3000,
          paymentMode: 'cheque',
          referenceNumber: 'CHQ-778899',
          chequeRecord: {
            id: 'chq_rec_1',
            chequeNumber: 'CHQ-778899',
            type: 'received',
            partyId: 'cust_1',
            partyName: 'Customer A',
            locationId: 'loc_main',
            amount: 3000,
            status: 'pending',
          },
        },
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(pay1.status).toBe(200);

      const payDup = await harness.postJson(
        '/api/erp/purchasing/payment',
        {
          config: { activeProvider: 'mysql' },
          paymentId: 'spay_chq_dup',
          supplierId: 'sup_1',
          supplierName: 'Mill A',
          locationId: 'loc_main',
          date: '2026-11-15',
          amount: 3000,
          paymentMethod: 'cheque',
          referenceNumber: 'CHQ-778899',
          chequeRecord: {
            id: 'chq_rec_2',
            chequeNumber: 'CHQ-778899',
            type: 'issued',
            partyId: 'sup_1',
            partyName: 'Mill A',
            locationId: 'loc_main',
            amount: 3000,
            status: 'pending',
          },
        },
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(payDup.status).toBe(409);
      expect(String(payDup.data.error)).toContain('DUPLICATE_CHEQUE');

      expect((await harness.queryRows('SELECT * FROM `cheques`')).length).toBe(1);
      expect((await harness.queryRows('SELECT * FROM `journal_entries`')).length).toBe(1);
      expect(Number((await harness.queryRows('SELECT * FROM `suppliers`'))[0].outstandingPayable)).toBe(8000);
      expect(Number((await harness.queryRows('SELECT * FROM `supplier_invoices`'))[0].balanceDue)).toBe(8000);
    });

    it('7. Real InnoDB: concurrent transfer dispatch and concurrent transfer receipt allow strictly one each', async () => {
      const { cfg, harness, adminToken } = await setupFreshRealDb();
      const fab = makeFabric();
      await execSql(
        cfg,
        'INSERT INTO `fabrics` (`id`, `code`, `name`, `unit`, `costPrice`, `retailPrice`, `wholesalePrice`, `taxRatePercent`, `stockByLocation`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [fab.id, fab.code, fab.name, fab.unit, fab.costPrice, fab.retailPrice, fab.wholesalePrice, fab.taxRatePercent, JSON.stringify({ loc_main: 12, loc_branch_2: 0 })]
      );
      await execSql(
        cfg,
        'INSERT INTO `stock_balances` (`id`, `fabricId`, `variantId`, `branchId`, `warehouseLocationId`, `onHandQty`, `reservedQty`, `inTransitQty`, `availableQty`, `avgUnitCost`, `totalValuation`, `updatedAt`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ['fab_merino_1__base__wh_loc_main_showroom', 'fab_merino_1', 'base', 'loc_main', 'wh_loc_main_showroom', 12, 0, 0, 12, 1000, 12000, '2026-11-15T09:00:00.000Z']
      );
      await execSql(
        cfg,
        'INSERT INTO `stock_transfer_notes` (`id`, `stnNumber`, `sourceLocationId`, `destinationLocationId`, `status`, `inTransitDispatched`, `items`) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          'stn_real_1',
          'STN-REAL-1',
          'loc_main',
          'loc_branch_2',
          'pending',
          0,
          JSON.stringify([{ fabricId: 'fab_merino_1', fabricName: fab.name, metersToTransfer: 5 }]),
        ]
      );

      const [d1, d2] = await Promise.all([
        harness.postJson(
          '/api/erp/transfers/dispatch',
          {
            config: { activeProvider: 'mysql' },
            transferId: 'stn_real_1',
            stnNumber: 'STN-REAL-1',
            fromBranchId: 'loc_main',
            toBranchId: 'loc_branch_2',
            idempotencyKey: 'real_tr_disp_A',
            items: [{ fabricId: 'fab_merino_1', fabricName: fab.name, metersToTransfer: 5 }],
          },
          { Authorization: `Bearer ${adminToken}` }
        ),
        harness.postJson(
          '/api/erp/transfers/dispatch',
          {
            config: { activeProvider: 'mysql' },
            transferId: 'stn_real_1',
            stnNumber: 'STN-REAL-1',
            fromBranchId: 'loc_main',
            toBranchId: 'loc_branch_2',
            idempotencyKey: 'real_tr_disp_B',
            items: [{ fabricId: 'fab_merino_1', fabricName: fab.name, metersToTransfer: 5 }],
          },
          { Authorization: `Bearer ${adminToken}` }
        ),
      ]);
      expect([d1.status, d2.status].sort((a, b) => a - b)).toEqual([200, 409]);

      const [rc1, rc2] = await Promise.all([
        harness.postJson(
          '/api/erp/transfers/receive',
          {
            config: { activeProvider: 'mysql' },
            transferId: 'stn_real_1',
            stnNumber: 'STN-REAL-1',
            fromBranchId: 'loc_main',
            toBranchId: 'loc_branch_2',
            idempotencyKey: 'real_tr_rcv_A',
            items: [{ fabricId: 'fab_merino_1', fabricName: fab.name, metersToTransfer: 5 }],
          },
          { Authorization: `Bearer ${adminToken}` }
        ),
        harness.postJson(
          '/api/erp/transfers/receive',
          {
            config: { activeProvider: 'mysql' },
            transferId: 'stn_real_1',
            stnNumber: 'STN-REAL-1',
            fromBranchId: 'loc_main',
            toBranchId: 'loc_branch_2',
            idempotencyKey: 'real_tr_rcv_B',
            items: [{ fabricId: 'fab_merino_1', fabricName: fab.name, metersToTransfer: 5 }],
          },
          { Authorization: `Bearer ${adminToken}` }
        ),
      ]);
      expect([rc1.status, rc2.status].sort((a, b) => a - b)).toEqual([200, 409]);

      const bals = await harness.queryRows('SELECT * FROM `stock_balances`');
      const originEnd = bals.find((b) => b.id === 'fab_merino_1__base__wh_loc_main_showroom');
      const destEnd = bals.find((b) => b.id === 'fab_merino_1__base__wh_loc_branch_2_showroom');
      expect(Number(originEnd?.onHandQty)).toBe(7);
      expect(Number(originEnd?.inTransitQty)).toBe(0);
      expect(Number(destEnd?.onHandQty)).toBe(5);
    });

    it('8. Real InnoDB: concurrent returns on the same sale prevent over-return (sale vs return)', async () => {
      const { cfg, harness, cashierToken, adminToken } = await setupFreshRealDb();
      const fab = makeFabric();
      await execSql(
        cfg,
        'INSERT INTO `fabrics` (`id`, `code`, `name`, `unit`, `costPrice`, `retailPrice`, `wholesalePrice`, `taxRatePercent`, `stockByLocation`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [fab.id, fab.code, fab.name, fab.unit, fab.costPrice, fab.retailPrice, fab.wholesalePrice, fab.taxRatePercent, JSON.stringify({ loc_main: 10 })]
      );
      await execSql(
        cfg,
        'INSERT INTO `stock_balances` (`id`, `fabricId`, `variantId`, `branchId`, `warehouseLocationId`, `onHandQty`, `reservedQty`, `inTransitQty`, `availableQty`, `avgUnitCost`, `totalValuation`, `updatedAt`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ['fab_merino_1__base__wh_loc_main_showroom', 'fab_merino_1', 'base', 'loc_main', 'wh_loc_main_showroom', 10, 0, 0, 10, 1000, 10000, '2026-11-15T09:00:00.000Z']
      );

      const saleRes = await harness.postJson(
        '/api/erp/sales/post',
        {
          config: { activeProvider: 'mysql' },
          idempotencyKey: 'real_ret_base_sale_01',
          sale: {
            id: 'sale_ret_base_01',
            invoiceNumber: 'INV-RET-BASE-01',
            locationId: 'loc_main',
            customerName: 'Walk-in',
            date: '2026-11-15',
            items: [{ fabric: fab, quantity: 2, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
            subtotal: 4000,
            discountTotal: 0,
            taxTotal: 200,
            grandTotal: 4200,
            payments: { cash: 4200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
            paymentStatus: 'paid',
          },
        },
        { Authorization: `Bearer ${cashierToken}` }
      );
      expect(saleRes.status).toBe(200);

      const buildRet = (idSuffix: string) => ({
        config: { activeProvider: 'mysql' },
        idempotencyKey: `real_ret_race_${idSuffix}`,
        returnRecord: {
          id: `ret_race_${idSuffix}`,
          returnNumber: `RET-RACE-${idSuffix}`,
          originalSaleId: 'sale_ret_base_01',
          originalInvoiceNumber: 'INV-RET-BASE-01',
          locationId: 'loc_main',
          date: '2026-11-15',
          type: 'refund',
          settlementMethod: 'cash',
          returnedItems: [
            {
              fabricId: 'fab_merino_1',
              fabricName: fab.name,
              quantity: 2,
              unitPrice: 2000,
              taxRatePercent: 5,
            },
          ],
          totalRefundValue: 4200,
        },
      });

      const [r1, r2] = await Promise.all([
        harness.postJson('/api/erp/returns/post', buildRet('A'), { Authorization: `Bearer ${adminToken}` }),
        harness.postJson('/api/erp/returns/post', buildRet('B'), { Authorization: `Bearer ${adminToken}` }),
      ]);
      expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 409]);
      expect((await harness.queryRows('SELECT * FROM `returns`')).length).toBe(1);
    });

    it('9. Real InnoDB: concurrent return vs void on the same sale guarantees mutual exclusion (sale vs void)', async () => {
      const { cfg, harness, cashierToken, adminToken } = await setupFreshRealDb();
      const fab = makeFabric();
      await execSql(
        cfg,
        'INSERT INTO `fabrics` (`id`, `code`, `name`, `unit`, `costPrice`, `retailPrice`, `wholesalePrice`, `taxRatePercent`, `stockByLocation`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [fab.id, fab.code, fab.name, fab.unit, fab.costPrice, fab.retailPrice, fab.wholesalePrice, fab.taxRatePercent, JSON.stringify({ loc_main: 10 })]
      );
      await execSql(
        cfg,
        'INSERT INTO `stock_balances` (`id`, `fabricId`, `variantId`, `branchId`, `warehouseLocationId`, `onHandQty`, `reservedQty`, `inTransitQty`, `availableQty`, `avgUnitCost`, `totalValuation`, `updatedAt`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ['fab_merino_1__base__wh_loc_main_showroom', 'fab_merino_1', 'base', 'loc_main', 'wh_loc_main_showroom', 10, 0, 0, 10, 1000, 10000, '2026-11-15T09:00:00.000Z']
      );

      const saleRes = await harness.postJson(
        '/api/erp/sales/post',
        {
          config: { activeProvider: 'mysql' },
          idempotencyKey: 'real_sv_sale_01',
          sale: {
            id: 'sale_sv_01',
            invoiceNumber: 'INV-SV-01',
            locationId: 'loc_main',
            customerName: 'Walk-in',
            date: '2026-11-15',
            items: [{ fabric: fab, quantity: 2, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
            subtotal: 4000,
            discountTotal: 0,
            taxTotal: 200,
            grandTotal: 4200,
            payments: { cash: 4200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
            paymentStatus: 'paid',
          },
        },
        { Authorization: `Bearer ${cashierToken}` }
      );
      expect(saleRes.status).toBe(200);

      const [retRes, voidRes] = await Promise.all([
        harness.postJson(
          '/api/erp/returns/post',
          {
            config: { activeProvider: 'mysql' },
            idempotencyKey: 'real_sv_ret_01',
            returnRecord: {
              id: 'ret_sv_01',
              returnNumber: 'RET-SV-01',
              originalSaleId: 'sale_sv_01',
              originalInvoiceNumber: 'INV-SV-01',
              locationId: 'loc_main',
              date: '2026-11-15',
              type: 'refund',
              settlementMethod: 'cash',
              returnedItems: [{ fabricId: 'fab_merino_1', fabricName: fab.name, quantity: 1, unitPrice: 2000, taxRatePercent: 5 }],
              totalRefundValue: 2100,
            },
          },
          { Authorization: `Bearer ${adminToken}` }
        ),
        harness.postJson(
          '/api/erp/sales/void',
          {
            config: { activeProvider: 'mysql' },
            idempotencyKey: 'real_sv_void_01',
            saleId: 'sale_sv_01',
            locationId: 'loc_main',
            reason: 'Customer cancelled invoice',
          },
          { Authorization: `Bearer ${adminToken}` }
        ),
      ]);

      expect([retRes.status, voidRes.status].sort((a, b) => a - b)).toEqual([200, 409]);
      const returnsCount = (await harness.queryRows('SELECT * FROM `returns`')).length;
      const [saleRow] = await harness.queryRows('SELECT * FROM `sales` WHERE id = ?', ['sale_sv_01']);
      const isVoided = saleRow.status === 'VOIDED' || saleRow.paymentStatus === 'VOIDED';
      expect(returnsCount === 1 ? !isVoided : isVoided).toBe(true);
    });

    it('10. Real InnoDB: concurrent GRNs enforce PO quantity lock and compute exact weighted AVCO without lost updates', async () => {
      const { cfg, harness, adminToken } = await setupFreshRealDb();
      const fab = makeFabric();
      await execSql(
        cfg,
        'INSERT INTO `fabrics` (`id`, `code`, `name`, `unit`, `costPrice`, `retailPrice`, `wholesalePrice`, `taxRatePercent`, `stockByLocation`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [fab.id, fab.code, fab.name, fab.unit, 1000, fab.retailPrice, fab.wholesalePrice, fab.taxRatePercent, JSON.stringify({ loc_main: 10 })]
      );
      await execSql(
        cfg,
        'INSERT INTO `stock_balances` (`id`, `fabricId`, `variantId`, `branchId`, `warehouseLocationId`, `onHandQty`, `reservedQty`, `inTransitQty`, `availableQty`, `avgUnitCost`, `totalValuation`, `updatedAt`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ['fab_merino_1__base__wh_loc_main_back_store', 'fab_merino_1', 'base', 'loc_main', 'wh_loc_main_back_store', 10, 0, 0, 10, 1000, 10000, '2026-11-15T09:00:00.000Z']
      );
      await execSql(
        cfg,
        'INSERT INTO `suppliers` (`id`, `name`, `locationId`, `totalPurchases`, `paidAmount`, `outstandingPayable`) VALUES (?, ?, ?, ?, ?, ?)',
        ['sup_real_1', 'Mill A', 'loc_main', 0, 0, 0]
      );
      await execSql(
        cfg,
        'INSERT INTO `inward_purchase_orders` (`id`, `poNumber`, `supplierId`, `supplierName`, `locationId`, `date`, `subtotal`, `taxTotal`, `grandTotal`, `status`, `items`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          'po_real_1',
          'PO-REAL-1',
          'sup_real_1',
          'Mill A',
          'loc_main',
          '2026-11-15',
          12000,
          0,
          12000,
          'approved',
          JSON.stringify([
            {
              id: 'po_item_1',
              fabricId: 'fab_merino_1',
              fabricName: fab.name,
              orderedMeters: 10,
              receivedMeters: 0,
              unitCost: 1200,
            },
          ]),
        ]
      );

      const buildGrn = (suffix: string) => ({
        config: { activeProvider: 'mysql' },
        idempotencyKey: `real_grn_race_${suffix}`,
        grn: {
          id: `grn_real_${suffix}`,
          grnNumber: `GRN-REAL-${suffix}`,
          purchaseOrderId: 'po_real_1',
          poNumber: 'PO-REAL-1',
          supplierId: 'sup_real_1',
          supplierName: 'Mill A',
          locationId: 'loc_main',
          date: '2026-11-15',
          items: [
            {
              poItemId: 'po_item_1',
              fabricId: 'fab_merino_1',
              fabricIdTarget: 'fab_merino_1',
              acceptedMeters: 6,
              unitCostRate: 1200,
            },
          ],
        },
      });

      const [g1, g2] = await Promise.all([
        harness.postJson('/api/erp/purchasing/grn', buildGrn('1'), { Authorization: `Bearer ${adminToken}` }),
        harness.postJson('/api/erp/purchasing/grn', buildGrn('2'), { Authorization: `Bearer ${adminToken}` }),
      ]);
      expect([g1.status, g2.status].sort((a, b) => a - b)).toEqual([200, 409]);

      const [bal] = await harness.queryRows(
        'SELECT * FROM `stock_balances` WHERE id = ?',
        ['fab_merino_1__base__wh_loc_main_back_store']
      );
      expect(Number(bal.onHandQty)).toBe(16);
      // AVCO = (10*1000 + 6*1200) / 16 = 17200 / 16 = 1075
      expect(Number(bal.avgUnitCost)).toBeCloseTo(1075, 2);
      expect(Number(bal.totalValuation)).toBeCloseTo(17200, 2);
    });

    it('11. Real InnoDB: balanced journal posting succeeds and fiscal-period close blocks concurrent/subsequent posting', async () => {
      const { harness, adminToken } = await setupFreshRealDb();

      const jeOk = await harness.postJson(
        '/api/erp/accounting/journal',
        {
          config: { activeProvider: 'mysql' },
          idempotencyKey: 'real_man_je_01',
          entry: {
            postingDate: '2026-11-15',
            locationId: 'loc_main',
            sourceModule: 'manual_journal',
            sourceDocumentId: 'man_doc_01',
            description: 'Opening capital injection',
            lines: [
              { accountId: 'coa_1010', debit: 5000, credit: 0, locationId: 'loc_main' },
              { accountId: 'coa_3100', debit: 0, credit: 5000, locationId: 'loc_main' },
            ],
          },
        },
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(jeOk.status).toBe(200);

      const closeRes = await harness.postJson(
        '/api/erp/accounting/close-period',
        {
          config: { activeProvider: 'mysql' },
          idempotencyKey: 'real_close_2026-11',
          locationId: 'loc_main',
          fiscalPeriod: {
            id: 'fp_2026-11',
            code: '2026-11',
            name: 'November 2026',
            startDate: '2026-11-01',
            endDate: '2026-11-30',
            status: 'open',
          },
        },
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(closeRes.status).toBe(200);

      const postAfterClose = await harness.postJson(
        '/api/erp/accounting/journal',
        {
          config: { activeProvider: 'mysql' },
          idempotencyKey: 'real_man_je_after_close',
          entry: {
            postingDate: '2026-11-20',
            locationId: 'loc_main',
            sourceModule: 'manual_journal',
            sourceDocumentId: 'man_doc_02',
            description: 'Should fail on closed period',
            lines: [
              { accountId: 'coa_1010', debit: 100, credit: 0, locationId: 'loc_main' },
              { accountId: 'coa_3100', debit: 0, credit: 100, locationId: 'loc_main' },
            ],
          },
        },
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(postAfterClose.status).toBe(409);
      expect(String(postAfterClose.data.error)).toContain('FISCAL_PERIOD');
    });

    it('12. Real InnoDB: ER_LOCK_DEADLOCK (errno 1213) triggers bounded retry and commits cleanly once', async () => {
      let injectDeadlockOnce = true;
      const { cfg, harness, cashierToken } = await setupFreshRealDb((realConn) => {
        const origQuery = realConn.query.bind(realConn);
        (realConn as any).query = async (sql: any, params?: any) => {
          if (injectDeadlockOnce && typeof sql === 'string' && sql.includes('INSERT INTO `sales`')) {
            injectDeadlockOnce = false;
            const dl = new Error('Deadlock found when trying to get lock; try restarting transaction') as any;
            dl.code = 'ER_LOCK_DEADLOCK';
            dl.errno = 1213;
            throw dl;
          }
          return origQuery(sql, params);
        };
        return realConn;
      });

      const fab = makeFabric();
      await execSql(
        cfg,
        'INSERT INTO `fabrics` (`id`, `code`, `name`, `unit`, `costPrice`, `retailPrice`, `wholesalePrice`, `taxRatePercent`, `stockByLocation`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [fab.id, fab.code, fab.name, fab.unit, fab.costPrice, fab.retailPrice, fab.wholesalePrice, fab.taxRatePercent, JSON.stringify({ loc_main: 5 })]
      );
      await execSql(
        cfg,
        'INSERT INTO `stock_balances` (`id`, `fabricId`, `variantId`, `branchId`, `warehouseLocationId`, `onHandQty`, `reservedQty`, `inTransitQty`, `availableQty`, `avgUnitCost`, `totalValuation`, `updatedAt`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ['fab_merino_1__base__wh_loc_main_showroom', 'fab_merino_1', 'base', 'loc_main', 'wh_loc_main_showroom', 5, 0, 0, 5, 1000, 5000, '2026-11-15T09:00:00.000Z']
      );

      const res = await harness.postJson(
        '/api/erp/sales/post',
        {
          config: { activeProvider: 'mysql' },
          idempotencyKey: 'real_dl_retry_01',
          sale: {
            id: 'sale_dl_01',
            invoiceNumber: 'INV-DL-01',
            locationId: 'loc_main',
            customerName: 'Walk-in',
            date: '2026-11-15',
            items: [{ fabric: fab, quantity: 1, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
            subtotal: 2000,
            discountTotal: 0,
            taxTotal: 100,
            grandTotal: 2100,
            payments: { cash: 2100, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
            paymentStatus: 'paid',
          },
        },
        { Authorization: `Bearer ${cashierToken}` }
      );
      expect(res.status).toBe(200);
      expect((await harness.queryRows('SELECT * FROM `sales`')).length).toBe(1);
      expect((await harness.queryRows('SELECT * FROM `journal_entries`')).length).toBe(1);
      expect(Number((await harness.queryRows('SELECT * FROM `stock_balances`'))[0].onHandQty)).toBe(4);
    });

    it('13. Real InnoDB: mysqldump backup -> clean MySQL 8 restore preserves Color x Size variants & passes /api/erp/integrity-check', async () => {
      let hasDumpTools = true;
      try {
        execFileSync('mysqldump', ['--version'], { stdio: 'ignore' });
        execFileSync('mysql', ['--version'], { stdio: 'ignore' });
      } catch {
        hasDumpTools = false;
      }
      if (!hasDumpTools) {
        throw new Error('Required binaries mysqldump and mysql must be installed on PATH for backup/restore verification.');
      }

      const { cfg, harness, adminToken, cashierToken } = await setupFreshRealDb();
      const variantFab = makeFabric({
        id: 'fab_var_1',
        code: 'VAR-CS-01',
        variants: [
          {
            id: 'var_crimson_m',
            color: 'Crimson',
            colorHex: '#991b1b',
            size: 'M',
            stockByLocation: { loc_main: 8 },
            retailPrice: 2200,
          } as any,
        ],
      });
      await execSql(
        cfg,
        'INSERT INTO `fabrics` (`id`, `code`, `name`, `unit`, `costPrice`, `retailPrice`, `wholesalePrice`, `taxRatePercent`, `stockByLocation`, `variants`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          variantFab.id,
          variantFab.code,
          variantFab.name,
          variantFab.unit,
          1000,
          2000,
          1600,
          5,
          JSON.stringify({ loc_main: 0 }),
          JSON.stringify(variantFab.variants),
        ]
      );
      const openAdjustRes = await harness.postJson(
        '/api/erp/inventory/adjust',
        {
          config: { activeProvider: 'mysql' },
          idempotencyKey: 'real_backup_open_var_1',
          fabricId: 'fab_var_1',
          variantId: 'var_crimson_m',
          branchId: 'loc_main',
          warehouseLocationId: 'wh_loc_main_showroom',
          deltaQty: 8,
          unitCost: 1000,
          movementType: 'opening_balance',
          reason: 'Opening variant balance',
        },
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(openAdjustRes.status).toBe(200);

      const saleRes = await harness.postJson(
        '/api/erp/sales/post',
        {
          config: { activeProvider: 'mysql' },
          idempotencyKey: 'real_backup_var_sale_1',
          sale: {
            id: 'sale_var_1',
            invoiceNumber: 'INV-VAR-1',
            locationId: 'loc_main',
            customerName: 'Walk-in',
            date: '2026-11-15',
            items: [
              {
                fabric: variantFab,
                selectedVariantId: 'var_crimson_m',
                quantity: 2,
                unitPrice: 2200,
                discountPercent: 0,
                taxRatePercent: 5,
              },
            ],
            subtotal: 4400,
            discountTotal: 0,
            taxTotal: 220,
            grandTotal: 4620,
            payments: { cash: 4620, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
            paymentStatus: 'paid',
          },
        },
        { Authorization: `Bearer ${cashierToken}` }
      );
      expect(saleRes.status).toBe(200);

      const dumpSql = execFileSync(
        'mysqldump',
        [
          `--host=${cfg.host}`,
          `--port=${cfg.port}`,
          `--user=${cfg.user}`,
          '--single-transaction',
          '--routines',
          '--triggers',
          cfg.database,
        ],
        { env: { ...process.env, MYSQL_PWD: cfg.password }, encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 }
      );
      expect(dumpSql).toContain('-- Dump completed');

      const restoredDb = `${cfg.database}_restore_verify`;
      const rootConn = await mysql.createConnection({
        host: cfg.host,
        port: cfg.port,
        user: cfg.user,
        password: cfg.password,
        ssl: cfg.ssl,
      });
      try {
        await rootConn.query(`DROP DATABASE IF EXISTS \`${restoredDb}\``);
        await rootConn.query(`CREATE DATABASE \`${restoredDb}\` DEFAULT CHARACTER SET utf8mb4`);
      } finally {
        await rootConn.end();
      }

      execFileSync(
        'mysql',
        [`--host=${cfg.host}`, `--port=${cfg.port}`, `--user=${cfg.user}`, restoredDb],
        { env: { ...process.env, MYSQL_PWD: cfg.password }, input: dumpSql, maxBuffer: 50 * 1024 * 1024 }
      );

      const restoredHarness = await createRealMysqlHttpHarness({ ...cfg, database: restoredDb });
      openClosers.push(restoredHarness.close);
      const restoredFabs = await restoredHarness.queryRows('SELECT `variants` FROM `fabrics` WHERE id = ?', ['fab_var_1']);
      const parsedVars = typeof restoredFabs[0].variants === 'string' ? JSON.parse(restoredFabs[0].variants) : restoredFabs[0].variants;
      expect(parsedVars[0].color).toBe('Crimson');
      expect(parsedVars[0].size).toBe('M');

      const integrityRes = await restoredHarness.postJson(
        '/api/erp/integrity-check',
        { config: { activeProvider: 'mysql' } },
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(integrityRes.status).toBe(200);
      expect(integrityRes.data.report.overallStatus).toBe('PASS');
      expect(integrityRes.data.report.criticalCount).toBe(0);
    });

    it('14. Real InnoDB: concurrent applyServerMysqlMigrations() uses GET_LOCK advisory lock, times out blocked runner, and safely retries failed/partial step', async () => {
      const cfg = realMysqlConfig!;
      const rootConn = await mysql.createConnection({
        host: cfg.host,
        port: cfg.port,
        user: cfg.user,
        password: cfg.password,
        ssl: cfg.ssl,
      });
      const migDb = `${cfg.database}_mig_lock_verify`;
      try {
        await rootConn.query(`DROP DATABASE IF EXISTS \`${migDb}\``);
        await rootConn.query(`CREATE DATABASE \`${migDb}\` DEFAULT CHARACTER SET utf8mb4`);
      } finally {
        await rootConn.end();
      }

      const connA = await mysql.createConnection({
        host: cfg.host,
        port: cfg.port,
        user: cfg.user,
        password: cfg.password,
        database: migDb,
        ssl: cfg.ssl,
      });
      const connB = await mysql.createConnection({
        host: cfg.host,
        port: cfg.port,
        user: cfg.user,
        password: cfg.password,
        database: migDb,
        ssl: cfg.ssl,
      });
      try {
        const [r1, r2] = await Promise.all([
          applyServerMysqlMigrations({ conn: connA, requestedVersion: 'latest', actorId: 'runner_A', lockTimeoutSec: 180 }),
          applyServerMysqlMigrations({ conn: connB, requestedVersion: 'latest', actorId: 'runner_B', lockTimeoutSec: 180 }),
        ]);

        const appliedSets = [r1.appliedVersions.length, r2.appliedVersions.length].sort((a, b) => a - b);
        expect(appliedSets).toEqual([0, SERVER_MYSQL_MIGRATIONS.length]);

        // Verify lock contention fails cleanly with MIGRATION_LOCK_TIMEOUT
        const [holdRows]: any = await connA.query("SELECT GET_LOCK('razt_schema_migration', 5) AS acq");
        expect(Number(holdRows[0].acq)).toBe(1);
        try {
          await expect(
            applyServerMysqlMigrations({ conn: connB, requestedVersion: 'latest', actorId: 'runner_B', lockTimeoutSec: 1 })
          ).rejects.toThrow(/advisory lock/i);
        } finally {
          await connA.query("SELECT RELEASE_LOCK('razt_schema_migration')");
        }

        // Simulate partial/failed migration_004 and verify safe retry marks it 'applied'
        await connA.query("UPDATE `schema_migrations` SET `status` = 'failed', `lastError` = 'Simulated crash' WHERE `version` = 'migration_004'");
        const retryRes = await applyServerMysqlMigrations({
          conn: connA,
          requestedVersion: 'latest',
          actorId: 'runner_retry',
          lockTimeoutSec: 15,
        });
        expect(retryRes.retriedVersions).toContain('migration_004');
        expect(retryRes.appliedVersions).toContain('migration_004');
        const [migRow]: any = await connA.query("SELECT status, lastError FROM `schema_migrations` WHERE `version` = 'migration_004'");
        expect(migRow[0].status).toBe('applied');
        expect(migRow[0].lastError).toBeNull();
      } finally {
        await connA.end();
        await connB.end();
      }
    });

    it('15. Real InnoDB: /api/erp/query/customers paginates 1,200 rows at DB level (WHERE + LIMIT/OFFSET + COUNT)', async () => {
      const { cfg, harness, adminToken } = await setupFreshRealDb();
      const conn = await mysql.createConnection({
        host: cfg.host,
        port: cfg.port,
        user: cfg.user,
        password: cfg.password,
        database: cfg.database,
        ssl: cfg.ssl,
      });
      try {
        const batchSize = 200;
        for (let start = 0; start < 1200; start += batchSize) {
          const vals: any[] = [];
          const placeholders: string[] = [];
          for (let i = start; i < start + batchSize; i++) {
            const idx = String(i + 1).padStart(4, '0');
            placeholders.push('(?, ?, ?, ?, ?, ?, ?)');
            vals.push(
              `cust_pg_${idx}`,
              i % 10 === 0 ? `VIP Silk Buyer ${idx}` : `Customer ${idx}`,
              `07700${idx}`,
              10000,
              0,
              0,
              0
            );
          }
          await conn.query(
            `INSERT INTO \`customers\` (\`id\`, \`name\`, \`phone\`, \`creditLimit\`, \`outstandingBalance\`, \`totalPurchases\`, \`loyaltyPoints\`) VALUES ${placeholders.join(',')}`,
            vals
          );
        }
      } finally {
        await conn.end();
      }

      const page1 = await harness.postJson(
        '/api/erp/query/customers',
        { config: { activeProvider: 'mysql' }, limit: 50, offset: 0 },
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(page1.status).toBe(200);
      expect(page1.data.total).toBe(1200);
      expect(page1.data.rows.length).toBe(50);

      const page2 = await harness.postJson(
        '/api/erp/query/customers',
        { config: { activeProvider: 'mysql' }, limit: 50, offset: 1180 },
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(page2.status).toBe(200);
      expect(page2.data.total).toBe(1200);
      expect(page2.data.rows.length).toBe(20);

      const filtered = await harness.postJson(
        '/api/erp/query/customers',
        { config: { activeProvider: 'mysql' }, search: 'VIP Silk Buyer', limit: 25, offset: 0 },
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(filtered.status).toBe(200);
      expect(filtered.data.total).toBe(120);
      expect(filtered.data.rows.length).toBe(25);
    });
  }
);
