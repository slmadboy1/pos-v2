import { UserRole } from '../types';

export const VALID_STAFF_ROLES: readonly UserRole[] = [
  'super_admin',
  'branch_admin',
  'store_manager',
  'inventory_manager',
  'cashier',
  'accountant',
  'wholesale_manager',
  'cutting_master',
  'tailor_master',
  'auditor',
  'staff',
] as const;

export const ALLOWED_MYSQL_TABLES = new Set<string>([
  'fabrics',
  'fabric_remnants',
  'sales',
  'returns',
  'pos_shifts',
  'float_discrepancy_alerts',
  'day_closing_reports',
  'customers',
  'branch_chats',
  'tailoring_orders',
  'storefront_sessions',
  'suppliers',
  'supplier_transactions',
  'purchase_orders',
  'inward_purchase_orders',
  'goods_received_notes',
  'wholesale_orders',
  'stock_transfers',
  'stock_transfer_notes',
  'inter_branch_settlements',
  'customer_credit_accounts',
  'customer_credit_txs',
  'bank_accounts',
  'cash_transactions',
  'cheques',
  'hand_exchanges',
  'staff_users',
  'terminal_sessions',
  'store_settings',
  'activity_logs',
  'locations',
]);

const PUBLIC_READ_TABLES = new Set<string>([
  'store_settings',
  'fabrics',
  'locations',
  'branch_chats',
]);

const SUPER_ADMIN_DELETE_TABLES = new Set<string>([
  'staff_users',
  'store_settings',
  'sales',
  'customer_credit_accounts',
  'customer_credit_txs',
  'pos_shifts',
  'cash_transactions',
  'bank_accounts',
  'float_discrepancy_alerts',
  'activity_logs',
  'day_closing_reports',
  'inward_purchase_orders',
  'returns',
  'inter_branch_settlements',
  'supplier_transactions',
]);

const MANAGER_DELETE_TABLES = new Set<string>([
  'fabrics',
  'customers',
  'suppliers',
  'cheques',
  'hand_exchanges',
  'wholesale_orders',
  'purchase_orders',
  'tailoring_orders',
  'goods_received_notes',
  'stock_transfer_notes',
  'stock_transfers',
  'fabric_remnants',
  'storefront_sessions',
  'locations',
]);

const SQL_IDENTIFIER_REGEX = /^[a-zA-Z0-9_]{1,64}$/;

export function isValidSqlIdentifier(name: string): boolean {
  return typeof name === 'string' && SQL_IDENTIFIER_REGEX.test(name);
}

export function normalizeMysqlTableName(rawTable: string): string {
  if (!rawTable || typeof rawTable !== 'string') return '';
  return rawTable
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase();
}

export function isValidPrice(val: unknown): boolean {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 100000000;
}

export function isValidBranch(locId: unknown): boolean {
  return typeof locId === 'string' && locId.length > 0 && locId.length <= 50;
}

export function isValidDocId(docId: unknown): boolean {
  return (
    typeof docId === 'string' &&
    docId.length > 0 &&
    docId.length <= 128 &&
    /^[a-zA-Z0-9_-]+$/.test(docId)
  );
}

export function hasValidVoidAudit(data: Record<string, any> | undefined | null): boolean {
  if (!data || typeof data !== 'object') return false;
  const isVoided = data.status === 'VOIDED' || data.paymentStatus === 'VOIDED';
  if (!isVoided) return true;
  return (
    typeof data.voidReason === 'string' &&
    data.voidReason.trim().length >= 3 &&
    typeof data.authorizedBy === 'string' &&
    data.authorizedBy.trim().length >= 1
  );
}

export function isStaffRole(role: string | undefined | null): boolean {
  return Boolean(role && VALID_STAFF_ROLES.includes(role as UserRole));
}

export function isManagerRole(role: string | undefined | null): boolean {
  return role === 'super_admin' || role === 'branch_admin' || role === 'store_manager';
}

export function isSuperAdminRole(role: string | undefined | null): boolean {
  return role === 'super_admin';
}

export function isDangerousMigrationSql(sql: string): string | null {
  const dangerousKeywords = [
    'INTO OUTFILE',
    'INTO DUMPFILE',
    'LOAD DATA LOCAL INFILE',
    'LOAD_FILE',
    'SHUTDOWN',
    'GRANT ALL',
    'REVOKE ALL',
  ];
  const upperSql = (sql || '').toUpperCase();
  for (const kw of dangerousKeywords) {
    if (upperSql.includes(kw)) {
      return kw;
    }
  }
  return null;
}

export interface MySqlAuthContext {
  authenticated: boolean;
  role: string;
  staffId?: string;
  isBootstrapMode?: boolean;
}

export interface MySqlAuthorizationResult {
  allowed: boolean;
  statusCode: number;
  code: string;
  reason?: string;
}

/**
 * Mirrors firestore.rules RBAC & field integrity checks for MySQL operations.
 */
export function authorizeMySqlOperation(params: {
  table: string;
  operation: 'READ' | 'INSERT' | 'UPDATE' | 'DELETE' | 'MIGRATE';
  data?: Record<string, any>;
  auth: MySqlAuthContext;
}): MySqlAuthorizationResult {
  const { operation, data = {}, auth } = params;
  const isBootstrap = Boolean(auth.isBootstrapMode);
  const role = auth.authenticated ? auth.role : 'guest';
  const staffAllowed = auth.authenticated && (isBootstrap || isStaffRole(role));
  const managerAllowed = auth.authenticated && (isBootstrap || isManagerRole(role));
  const superAdminAllowed = auth.authenticated && (isBootstrap || isSuperAdminRole(role));

  if (operation === 'MIGRATE') {
    if (!superAdminAllowed) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'RBAC_FORBIDDEN',
        reason: 'Super Admin authority is required to execute direct SQL schema migration.',
      };
    }
    return { allowed: true, statusCode: 200, code: 'OK' };
  }

  const normalizedTable = normalizeMysqlTableName(params.table);
  if (!isValidSqlIdentifier(params.table) || !ALLOWED_MYSQL_TABLES.has(normalizedTable)) {
    return {
      allowed: false,
      statusCode: 400,
      code: 'DISALLOWED_TABLE',
      reason: `Table "${params.table}" is not in the authorized ERP schema allowlist.`,
    };
  }

  // READ operations
  if (operation === 'READ') {
    if (PUBLIC_READ_TABLES.has(normalizedTable)) {
      return { allowed: true, statusCode: 200, code: 'OK' };
    }
    if (!staffAllowed) {
      return {
        allowed: false,
        statusCode: auth.authenticated ? 403 : 401,
        code: 'RBAC_FORBIDDEN',
        reason: `Staff terminal session required to read "${normalizedTable}".`,
      };
    }
    return { allowed: true, statusCode: 200, code: 'OK' };
  }

  // DELETE operations
  if (operation === 'DELETE') {
    if (SUPER_ADMIN_DELETE_TABLES.has(normalizedTable)) {
      if (!superAdminAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: `Super Admin privileges required to delete records from "${normalizedTable}".`,
        };
      }
      if ((normalizedTable === 'sales' || normalizedTable === 'cash_transactions') && data && Object.keys(data).length > 1) {
        if (!hasValidVoidAudit(data)) {
          return {
            allowed: false,
            statusCode: 403,
            code: 'AUDIT_REQUIRED',
            reason: 'Deleting financial records requires a valid voidReason and authorizedBy audit trail.',
          };
        }
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    if (MANAGER_DELETE_TABLES.has(normalizedTable)) {
      if (!managerAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: `Manager or Super Admin privileges required to delete records from "${normalizedTable}".`,
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    if (normalizedTable === 'branch_chats') {
      if (!staffAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Staff session required to remove branch chat threads.',
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    if (!superAdminAllowed) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'RBAC_FORBIDDEN',
        reason: `Administrative privilege required to delete from "${normalizedTable}".`,
      };
    }
    return { allowed: true, statusCode: 200, code: 'OK' };
  }

  // INSERT & UPDATE operations
  switch (normalizedTable) {
    case 'staff_users': {
      if (!superAdminAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Only Super Admin can create or modify staff accounts and roles.',
        };
      }
      if (
        typeof data.username !== 'string' ||
        data.username.trim().length < 2 ||
        data.username.trim().length > 60 ||
        !isStaffRole(data.role)
      ) {
        return {
          allowed: false,
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          reason: 'Invalid staff username (2-60 chars) or unrecognized RBAC role.',
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'store_settings': {
      if (!superAdminAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Only Super Admin can update global store settings.',
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'activity_logs': {
      if (operation === 'UPDATE') {
        return {
          allowed: false,
          statusCode: 403,
          code: 'IMMUTABLE_AUDIT_LOG',
          reason: 'Audit trail records are immutable and cannot be modified.',
        };
      }
      if (!staffAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Staff session required to record activity logs.',
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'fabrics': {
      if (!staffAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Operational staff session required to modify inventory.',
        };
      }
      if (
        typeof data.name !== 'string' ||
        data.name.trim().length === 0 ||
        data.name.length > 200 ||
        (data.retailPrice !== undefined && !isValidPrice(Number(data.retailPrice)))
      ) {
        return {
          allowed: false,
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          reason: 'Fabric record requires a valid name (1-200 chars) and non-negative retailPrice.',
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'sales': {
      if (!staffAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Operational staff session required to record or edit sales.',
        };
      }
      if (
        (operation === 'INSERT' && (typeof data.invoiceNumber !== 'string' || !data.invoiceNumber.trim())) ||
        (data.grandTotal !== undefined && !isValidPrice(Number(data.grandTotal))) ||
        (operation === 'INSERT' && data.locationId !== undefined && !isValidBranch(data.locationId)) ||
        !hasValidVoidAudit(data)
      ) {
        return {
          allowed: false,
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          reason: 'Sale requires valid invoiceNumber, branch, non-negative grandTotal, and voidReason/authorizedBy if voided.',
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'cash_transactions': {
      if (operation === 'UPDATE') {
        if (!managerAllowed) {
          return {
            allowed: false,
            statusCode: 403,
            code: 'RBAC_FORBIDDEN',
            reason: 'Manager or Super Admin privileges required to modify cash register movements.',
          };
        }
        if (!hasValidVoidAudit(data)) {
          return {
            allowed: false,
            statusCode: 400,
            code: 'AUDIT_REQUIRED',
            reason: 'Voiding a cash transaction requires voidReason (min 3 chars) and authorizedBy.',
          };
        }
        return { allowed: true, statusCode: 200, code: 'OK' };
      }
      if (!staffAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Staff session required to record cash movements.',
        };
      }
      if (
        !isValidPrice(Number(data.amount)) ||
        !['cash_in', 'cash_out'].includes(String(data.type || '')) ||
        !isValidBranch(data.locationId)
      ) {
        return {
          allowed: false,
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          reason: 'Cash transaction requires valid amount, type (cash_in/cash_out), and locationId.',
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'bank_accounts': {
      if (!managerAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Manager or Super Admin authority required for bank account changes.',
        };
      }
      if (data.accountNumber !== undefined && (typeof data.accountNumber !== 'string' || data.accountNumber.length > 50)) {
        return {
          allowed: false,
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          reason: 'Invalid bank accountNumber (max 50 chars).',
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'customer_credit_txs': {
      if (operation === 'UPDATE' && !managerAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Manager or Super Admin authority required to update credit ledger transactions.',
        };
      }
      if (!staffAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Staff session required for credit transactions.',
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'branch_chats': {
      if (data.customerName !== undefined && (typeof data.customerName !== 'string' || data.customerName.length > 150)) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Invalid customerName length.' };
      }
      if (data.message !== undefined && (typeof data.message !== 'string' || data.message.length > 2000)) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Message exceeds 2000 character limit.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'storefront_sessions': {
      const dur = Number(data.durationSeconds ?? 0);
      if (!Number.isFinite(dur) || dur < 0 || dur > 86400) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Invalid session durationSeconds.' };
      }
      if (data.deviceType && !['mobile', 'tablet', 'desktop'].includes(String(data.deviceType))) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Invalid deviceType.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    default: {
      if (!staffAllowed) {
        return {
          allowed: false,
          statusCode: auth.authenticated ? 403 : 401,
          code: 'RBAC_FORBIDDEN',
          reason: `Verified staff session required to write to "${normalizedTable}".`,
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }
  }
}
