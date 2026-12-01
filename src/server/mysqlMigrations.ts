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
        summary TEXT,
        locationId VARCHAR(64)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS pos_shifts (
        id VARCHAR(64) PRIMARY KEY,
        shiftNumber VARCHAR(64) UNIQUE NOT NULL,
        locationId VARCHAR(64),
        cashierId VARCHAR(64),
        openingFloat DECIMAL(14,2) DEFAULT 0,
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
        if (err?.code === 'ER_DUP_FIELDNAME' || err?.code === 'ER_TABLE_EXISTS_ERROR') {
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
