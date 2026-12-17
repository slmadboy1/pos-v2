import mysql from 'mysql2/promise';
import { REAL_MYSQL_INNODB_TABLES } from '../test-utils/mysqlRealInnoDbSchema';

export interface ServerMigrationStep {
  version: string;
  description: string;
  statements: string[];
}

const MIGRATION_001_TABLES = new Set([
  'store_settings',
  'locations',
  'warehouse_locations',
  'chart_of_accounts',
  'fiscal_periods',
  'fabrics',
  'staff_users',
  'staff_credentials_private',
  'customers',
  'suppliers',
]);

const MIGRATION_002_TABLES = new Set([
  'stock_balances',
  'stock_movements',
  'inventory_cost_snapshots',
  'journal_entries',
  'journal_lines',
  'sales',
  'returns',
  'return_vouchers',
  'customer_credit_accounts',
  'customer_credit_txs',
  'goods_received_notes',
  'inward_purchase_orders',
  'supplier_invoices',
  'supplier_transactions',
  'payment_allocations',
  'stock_transfer_notes',
  'stock_transfers',
  'inter_branch_settlements',
  'tailoring_orders',
  'cash_transactions',
  'bank_accounts',
  'cheques',
  'hand_exchanges',
  'audit_events',
  'sync_idempotency_keys',
]);

function extractDdlStatementsFor(names: Set<string>): string[] {
  return REAL_MYSQL_INNODB_TABLES.filter((t) => names.has(t.name)).map((t) =>
    t.ddl.replace(/^CREATE TABLE\s+/i, 'CREATE TABLE IF NOT EXISTS ')
  );
}

export const SERVER_MYSQL_MIGRATIONS: readonly ServerMigrationStep[] = [
  {
    version: 'migration_001',
    description: 'Core catalog, branches, warehouses, chart of accounts, staff directory & isolated credential vault',
    statements: [
      ...extractDdlStatementsFor(MIGRATION_001_TABLES),
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(64) PRIMARY KEY,
        appliedAt VARCHAR(64) NOT NULL,
        appliedBy VARCHAR(64) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS erp_bootstrap_state (
        id VARCHAR(32) PRIMARY KEY,
        completed TINYINT(1) NOT NULL DEFAULT 1,
        completedAt VARCHAR(64) NOT NULL,
        bootstrapAdminId VARCHAR(64) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS terminal_sessions (
        uid VARCHAR(128) PRIMARY KEY,
        staffId VARCHAR(64) NOT NULL,
        username VARCHAR(64) NOT NULL,
        role VARCHAR(64) NOT NULL,
        assignedLocationId VARCHAR(64),
        updatedAt VARCHAR(64) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    version: 'migration_002',
    description: 'Double-entry GL journals, immutable stock ledger, purchasing 3-way match, AR/AP, treasury & idempotency tables',
    statements: [
      ...extractDdlStatementsFor(MIGRATION_002_TABLES),
      `CREATE TABLE IF NOT EXISTS activity_logs (
        id VARCHAR(64) PRIMARY KEY,
        timestamp VARCHAR(64),
        action VARCHAR(128),
        actorId VARCHAR(64),
        performedBy VARCHAR(128),
        actorRole VARCHAR(64),
        summary TEXT,
        locationId VARCHAR(64),
        targetEntity VARCHAR(80),
        targetId VARCHAR(128),
        amount DECIMAL(14,2)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS pos_shifts (
        id VARCHAR(64) PRIMARY KEY,
        shiftNumber VARCHAR(64) UNIQUE NOT NULL,
        locationId VARCHAR(64),
        cashierId VARCHAR(64),
        operatorId VARCHAR(64),
        operatorName VARCHAR(128),
        openingFloat DECIMAL(14,2) DEFAULT 0,
        cashSales DECIMAL(14,2) DEFAULT 0,
        cardSales DECIMAL(14,2) DEFAULT 0,
        creditSales DECIMAL(14,2) DEFAULT 0,
        chequeSales DECIMAL(14,2) DEFAULT 0,
        totalSalesAmount DECIMAL(14,2) DEFAULT 0,
        expectedCashAtClose DECIMAL(14,2) DEFAULT 0,
        totalBillsProcessed INT DEFAULT 0,
        cashRefunds DECIMAL(14,2) DEFAULT 0,
        cashExpenses DECIMAL(14,2) DEFAULT 0,
        nonSaleCashIn DECIMAL(14,2) DEFAULT 0,
        openedAt VARCHAR(64),
        closedAt VARCHAR(64),
        status VARCHAR(32) DEFAULT 'open'
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS system_alerts (
        id VARCHAR(128) PRIMARY KEY,
        sourceType VARCHAR(32) NOT NULL,
        category VARCHAR(64) NOT NULL,
        severity VARCHAR(32) NOT NULL,
        status VARCHAR(32) NOT NULL,
        title VARCHAR(255) NOT NULL,
        summary VARCHAR(500),
        locationId VARCHAR(64) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    version: 'migration_003',
    description: 'Security hardening: staff sessionVersion revocation column & idempotent result payload store',
    statements: [
      'ALTER TABLE `staff_users` ADD COLUMN `sessionVersion` INT NOT NULL DEFAULT 1',
      'ALTER TABLE `sync_idempotency_keys` ADD COLUMN `resultPayload` LONGTEXT',
    ],
  },
  {
    version: 'migration_004',
    description: 'Full production column parity (void/shift/transfer/cash/ledger) & operational tables',
    statements: [
      "ALTER TABLE `sales` ADD COLUMN `status` VARCHAR(32) DEFAULT 'completed'",
      'ALTER TABLE `sales` ADD COLUMN `voidReason` TEXT',
      'ALTER TABLE `sales` ADD COLUMN `authorizedBy` VARCHAR(128)',
      'ALTER TABLE `sales` ADD COLUMN `voidedAt` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `inTransitDispatchedAt` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `inTransitTotalCost` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `receiptConfirmedAt` VARCHAR(64)',
      'ALTER TABLE `cash_transactions` ADD COLUMN `shiftId` VARCHAR(96)',
      'ALTER TABLE `cash_transactions` ADD COLUMN `referenceId` VARCHAR(128)',
      'ALTER TABLE `cash_transactions` ADD COLUMN `paymentMode` VARCHAR(32)',
      'ALTER TABLE `cash_transactions` ADD COLUMN `performedBy` VARCHAR(128)',
      'ALTER TABLE `cash_transactions` ADD COLUMN `timestamp` VARCHAR(64)',
      'ALTER TABLE `pos_shifts` ADD COLUMN `operatorId` VARCHAR(64)',
      'ALTER TABLE `pos_shifts` ADD COLUMN `operatorName` VARCHAR(128)',
      'ALTER TABLE `pos_shifts` ADD COLUMN `cashSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `cardSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `creditSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `chequeSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `totalSalesAmount` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `expectedCashAtClose` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `totalBillsProcessed` INT DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `cashRefunds` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `cashExpenses` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `nonSaleCashIn` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `bank_accounts` ADD COLUMN `bankName` VARCHAR(128)',
      'ALTER TABLE `bank_accounts` ADD COLUMN `locationId` VARCHAR(64)',
      'ALTER TABLE `bank_accounts` ADD COLUMN `balance` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `customer_credit_txs` ADD COLUMN `locationId` VARCHAR(64)',
      'ALTER TABLE `customer_credit_txs` ADD COLUMN `description` TEXT',
      'ALTER TABLE `customer_credit_txs` ADD COLUMN `createdBy` VARCHAR(128)',
      'ALTER TABLE `supplier_transactions` ADD COLUMN `locationId` VARCHAR(64)',
      'ALTER TABLE `supplier_transactions` ADD COLUMN `createdBy` VARCHAR(128)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `originLocationId` VARCHAR(64)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `returningLocationId` VARCHAR(64)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `referenceId` VARCHAR(128)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `createdBy` VARCHAR(128)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `date` VARCHAR(64)',
      'ALTER TABLE `activity_logs` ADD COLUMN `performedBy` VARCHAR(128)',
      'ALTER TABLE `activity_logs` ADD COLUMN `actorRole` VARCHAR(64)',
      'ALTER TABLE `activity_logs` ADD COLUMN `targetEntity` VARCHAR(80)',
      'ALTER TABLE `activity_logs` ADD COLUMN `targetId` VARCHAR(128)',
      'ALTER TABLE `activity_logs` ADD COLUMN `amount` DECIMAL(14,2)',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `linkedFabricId` VARCHAR(64)',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `fabricMetersConsumed` DECIMAL(14,4) DEFAULT 0',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `metersConsumed` DECIMAL(14,4) DEFAULT 0',
      'ALTER TABLE `fabrics` ADD COLUMN `locationId` VARCHAR(64)',
      'ALTER TABLE `fabrics` ADD COLUMN `offerPrice` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `fabrics` ADD COLUMN `barcodePriceVariants` JSON',
      `CREATE TABLE IF NOT EXISTS pricing_rules (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        locationId VARCHAR(64),
        active TINYINT(1) NOT NULL DEFAULT 1,
        priority INT DEFAULT 0,
        rulesPayload JSON
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS rfqs (
        id VARCHAR(64) PRIMARY KEY,
        rfqNumber VARCHAR(64),
        supplierId VARCHAR(64),
        locationId VARCHAR(64) NOT NULL,
        status VARCHAR(32),
        items JSON
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS supplier_quotations (
        id VARCHAR(64) PRIMARY KEY,
        quotationNumber VARCHAR(64),
        supplierId VARCHAR(64),
        locationId VARCHAR(64) NOT NULL,
        status VARCHAR(32),
        items JSON
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS fabric_remnants (
        id VARCHAR(64) PRIMARY KEY,
        fabricId VARCHAR(64),
        locationId VARCHAR(64) NOT NULL,
        lengthMeters DECIMAL(14,4) NOT NULL DEFAULT 0,
        totalDiscountedPrice DECIMAL(14,2) NOT NULL DEFAULT 0
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS branch_chats (
        id VARCHAR(96) PRIMARY KEY,
        locationId VARCHAR(64) NOT NULL,
        customerName VARCHAR(150),
        message TEXT,
        timestamp VARCHAR(64)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS storefront_orders (
        id VARCHAR(64) PRIMARY KEY,
        orderNumber VARCHAR(64),
        locationId VARCHAR(64),
        status VARCHAR(32),
        grandTotal DECIMAL(14,2) DEFAULT 0,
        items JSON
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS storefront_sessions (
        id VARCHAR(96) PRIMARY KEY,
        durationSeconds INT DEFAULT 0,
        deviceType VARCHAR(32),
        timestamp VARCHAR(64)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS float_discrepancy_alerts (
        id VARCHAR(96) PRIMARY KEY,
        locationId VARCHAR(64) NOT NULL,
        shiftId VARCHAR(96),
        amount DECIMAL(14,2) DEFAULT 0,
        status VARCHAR(32)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS day_closing_reports (
        id VARCHAR(96) PRIMARY KEY,
        locationId VARCHAR(64) NOT NULL,
        date VARCHAR(32) NOT NULL,
        totalSales DECIMAL(14,2) DEFAULT 0,
        closedBy VARCHAR(128)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS purchase_orders (
        id VARCHAR(64) PRIMARY KEY,
        poNumber VARCHAR(64),
        supplierId VARCHAR(64),
        locationId VARCHAR(64) NOT NULL,
        totalAmount DECIMAL(14,2) DEFAULT 0,
        status VARCHAR(32)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS wholesale_orders (
        id VARCHAR(64) PRIMARY KEY,
        orderNumber VARCHAR(64),
        customerId VARCHAR(64),
        locationId VARCHAR(64) NOT NULL,
        totalAmount DECIMAL(14,2) DEFAULT 0,
        status VARCHAR(32)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
];

export const MIGRATION_VERSION_MAP = new Map<string, ServerMigrationStep>(
  SERVER_MYSQL_MIGRATIONS.map((step) => [step.version, step])
);

export function resolveMigrationPlan(requestedVersion: string): {
  ok: boolean;
  steps?: ServerMigrationStep[];
  error?: string;
} {
  const normalized = String(requestedVersion || 'latest').trim();
  if (normalized === 'latest') {
    return { ok: true, steps: [...SERVER_MYSQL_MIGRATIONS] };
  }
  const idx = SERVER_MYSQL_MIGRATIONS.findIndex((s) => s.version === normalized);
  if (idx < 0) {
    return {
      ok: false,
      error: `Unknown server migration version "${requestedVersion}". Allowed versions: ${SERVER_MYSQL_MIGRATIONS.map((s) => s.version).join(', ')}, latest.`,
    };
  }
  return { ok: true, steps: SERVER_MYSQL_MIGRATIONS.slice(0, idx + 1) };
}

export async function applyServerMysqlMigrations(params: {
  conn: mysql.Connection;
  requestedVersion: string;
  actorId: string;
}): Promise<{ appliedVersions: string[]; skippedVersions: string[]; tables: string[] }> {
  const { conn, requestedVersion, actorId } = params;
  const plan = resolveMigrationPlan(requestedVersion);
  if (!plan.ok || !plan.steps) {
    const err = new Error(plan.error || 'Unknown migration version.') as Error & { code: string };
    err.code = 'UNKNOWN_MIGRATION_VERSION';
    throw err;
  }

  await conn.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(64) PRIMARY KEY,
      appliedAt VARCHAR(64) NOT NULL,
      appliedBy VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );

  const [existingRows]: any = await conn.query('SELECT version FROM `schema_migrations`');
  const alreadyApplied = new Set<string>(
    Array.isArray(existingRows) ? existingRows.map((r: any) => String(r.version)) : []
  );

  const appliedVersions: string[] = [];
  const skippedVersions: string[] = [];

  for (const step of plan.steps) {
    if (alreadyApplied.has(step.version)) {
      skippedVersions.push(step.version);
      continue;
    }

    for (const stmt of step.statements) {
      try {
        await conn.query(stmt);
      } catch (err: any) {
        if (
          err?.code === 'ER_DUP_FIELDNAME' ||
          err?.code === 'ER_TABLE_EXISTS_ERROR' ||
          err?.code === 'ER_DUP_KEYNAME'
        ) {
          continue;
        }
        throw err;
      }
    }

    await conn.query(
      'INSERT INTO `schema_migrations` (version, appliedAt, appliedBy) VALUES (?, ?, ?)',
      [step.version, new Date().toISOString(), actorId]
    );
    appliedVersions.push(step.version);
  }

  let tables: string[] = [];
  try {
    const [tableRows]: any = await conn.query('SHOW TABLES');
    tables = Array.isArray(tableRows) ? tableRows.map((t: any) => String(Object.values(t)[0])) : [];
  } catch {
    tables = [];
  }

  return { appliedVersions, skippedVersions, tables };
}
