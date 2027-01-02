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
  'return_vouchers',
  'system_alerts',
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
  'chart_of_accounts',
  'fiscal_periods',
  'journal_entries',
  'journal_lines',
  'warehouse_locations',
  'stock_balances',
  'stock_movements',
  'inventory_cost_snapshots',
  'rfqs',
  'supplier_quotations',
  'supplier_invoices',
  'payment_allocations',
  'audit_events',
  'sync_idempotency_keys',
  'pricing_rules',
  'storefront_orders',
  'staff_credentials_private',
  'whatsapp_notifications',
  'whatsapp_campaigns',
  'whatsapp_crm_rules',
  'whatsapp_provider_secrets',
  'supplier_payment_reminders',
  'vendor_returns',
]);

export const IMMUTABLE_LEDGER_TABLES = new Set<string>([
  'stock_movements',
  'journal_entries',
  'journal_lines',
  'audit_events',
  'activity_logs',
  'sync_idempotency_keys',
  'inventory_cost_snapshots',
]);

/**
 * Authoritative ERP ledger, financial, inventory balance, and credential tables
 * that MUST NOT be mutated via generic `/api/db/mysql/mutate` calls.
 * All writes to these tables must go through atomic `/api/erp/*` or `/api/auth/*` endpoints.
 */
export const ATOMIC_ERP_ONLY_TABLES = new Set<string>([
  'journal_entries',
  'journal_lines',
  'stock_balances',
  'stock_movements',
  'inventory_cost_snapshots',
  'audit_events',
  'sync_idempotency_keys',
  'payment_allocations',
  'sales',
  'returns',
  'return_vouchers',
  'customer_credit_accounts',
  'customer_credit_txs',
  'supplier_invoices',
  'supplier_transactions',
  'goods_received_notes',
  'purchase_orders',
  'inward_purchase_orders',
  'wholesale_orders',
  'day_closing_reports',
  'fabric_remnants',
  'pricing_rules',
  'warehouse_locations',
  'bank_accounts',
  'cash_transactions',
  'pos_shifts',
  'cheques',
  'hand_exchanges',
  'stock_transfer_notes',
  'stock_transfers',
  'inter_branch_settlements',
  'staff_credentials_private',
  'whatsapp_provider_secrets',
]);

export function isAtomicErpOnlyTable(table: string): boolean {
  return ATOMIC_ERP_ONLY_TABLES.has(normalizeMysqlTableName(table));
}

const PUBLIC_READ_TABLES = new Set<string>([
  'store_settings',
  'locations',
]);

export const BROAD_READ_DISABLED_TABLES = new Set<string>([
  'sales',
  'returns',
  'return_vouchers',
  'journal_entries',
  'journal_lines',
  'cash_transactions',
  'bank_accounts',
  'supplier_transactions',
  'supplier_invoices',
  'goods_received_notes',
  'payment_allocations',
  'audit_events',
  'activity_logs',
  'customers',
  'customer_credit_accounts',
  'customer_credit_txs',
  'suppliers',
  'cheques',
  'hand_exchanges',
  'day_closing_reports',
  'pos_shifts',
  'inventory_cost_snapshots',
  'sync_idempotency_keys',
  'stock_movements',
  'stock_balances',
  'staff_users',
  'terminal_sessions',
  'inter_branch_settlements',
  'storefront_sessions',
  'storefront_orders',
  'wholesale_orders',
  'purchase_orders',
  'inward_purchase_orders',
  'tailoring_orders',
  'stock_transfer_notes',
  'stock_transfers',
  'rfqs',
  'supplier_quotations',
  'float_discrepancy_alerts',
  'system_alerts',
  'branch_chats',
  'pricing_rules',
  'whatsapp_notifications',
  'whatsapp_campaigns',
  'whatsapp_crm_rules',
  'supplier_payment_reminders',
  'vendor_returns',
]);

export const SUPER_ADMIN_DELETE_TABLES = new Set<string>([
  'staff_users',
  'store_settings',
  'sales',
  'customer_credit_accounts',
  'customer_credit_txs',
  'pos_shifts',
  'cash_transactions',
  'bank_accounts',
  'float_discrepancy_alerts',
  'system_alerts',
  'activity_logs',
  'day_closing_reports',
  'returns',
  'return_vouchers',
  'inter_branch_settlements',
]);

export const MANAGER_DELETE_TABLES = new Set<string>([
  'fabrics',
  'customers',
  'suppliers',
  'cheques',
  'hand_exchanges',
  'wholesale_orders',
  'purchase_orders',
  'inward_purchase_orders',
  'tailoring_orders',
  'goods_received_notes',
  'stock_transfer_notes',
  'stock_transfers',
  'fabric_remnants',
  'supplier_transactions',
  'storefront_sessions',
  'locations',
  'whatsapp_notifications',
  'whatsapp_campaigns',
  'whatsapp_crm_rules',
  'supplier_payment_reminders',
  'vendor_returns',
]);

/**
 * Operational tables wiped during Super Admin operational reset (matches wipeFirestoreCollectionsExceptSettings).
 */
export const OPERATIONAL_WIPE_MYSQL_TABLES: readonly string[] = [
  'fabrics',
  'fabric_remnants',
  'sales',
  'returns',
  'return_vouchers',
  'system_alerts',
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
  'activity_logs',
  'journal_entries',
  'journal_lines',
  'stock_balances',
  'stock_movements',
  'inventory_cost_snapshots',
  'rfqs',
  'supplier_quotations',
  'supplier_invoices',
  'payment_allocations',
  'audit_events',
  'sync_idempotency_keys',
  'storefront_orders',
  'whatsapp_notifications',
  'whatsapp_campaigns',
  'whatsapp_crm_rules',
  'supplier_payment_reminders',
  'vendor_returns',
] as const;

const SQL_IDENTIFIER_REGEX = /^[a-zA-Z0-9_]{1,64}$/;

export function isGlobalBranchAccess(role: string, assignedLocationId: unknown): boolean {
  if (isSuperAdminRole(role)) return true;
  const assigned = typeof assignedLocationId === 'string' ? assignedLocationId.trim() : '';
  return (role === 'accountant' || role === 'auditor') && assigned === 'all';
}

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

export function sanitizeStaffRecordForRead<T extends Record<string, any>>(row: T): T {
  const copy: Record<string, any> = { ...row };
  if (typeof copy.password === 'string' && copy.password.length > 0 && !copy.password.startsWith('[SECURED_')) {
    copy.password = `[SECURED_${copy.password.length}]`;
  }
  if (typeof copy.pin === 'string' && copy.pin.length > 0 && !copy.pin.startsWith('[SECURED_')) {
    copy.pin = `[SECURED_PIN_${copy.pin.length}]`;
  }
  return copy as T;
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
  assignedLocationId?: string;
  isBootstrapMode?: boolean;
}

export interface MySqlAuthorizationResult {
  allowed: boolean;
  statusCode: number;
  code: string;
  reason?: string;
}

/**
 * Mirrors every collection & validation rule in firestore.rules for MySQL operations.
 */
export function authorizeMySqlOperation(params: {
  table: string;
  operation: 'READ' | 'INSERT' | 'UPDATE' | 'DELETE' | 'MIGRATE' | 'WIPE';
  data?: Record<string, any>;
  existingData?: Record<string, any> | null;
  auth: MySqlAuthContext;
}): MySqlAuthorizationResult {
  const { operation, data = {}, existingData = null, auth } = params;
  const isBootstrap = Boolean(auth.isBootstrapMode);
  const role = auth.authenticated ? auth.role : 'guest';
  const staffAllowed = auth.authenticated && (isBootstrap || isStaffRole(role));
  const managerAllowed = auth.authenticated && (isBootstrap || isManagerRole(role));
  const superAdminAllowed = auth.authenticated && (isBootstrap || isSuperAdminRole(role));

  if (operation === 'MIGRATE' || operation === 'WIPE') {
    if (!superAdminAllowed) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'RBAC_FORBIDDEN',
        reason:
          operation === 'WIPE'
            ? 'Super Admin authority is required to wipe operational database tables.'
            : 'Super Admin authority is required to execute direct SQL schema migration.',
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

  // READ operations (mirrors firestore.rules + restricts broad dumps of sensitive ERP tables)
  if (operation === 'READ') {
    if (normalizedTable === 'staff_credentials_private' || normalizedTable === 'whatsapp_provider_secrets') {
      return {
        allowed: false,
        statusCode: 403,
        code: 'CREDENTIAL_ISOLATED',
        reason: `Private vault table "${normalizedTable}" cannot be read over client table fetch endpoints.`,
      };
    }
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
    if (BROAD_READ_DISABLED_TABLES.has(normalizedTable)) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'BROAD_TABLE_READ_DISABLED',
        reason: `Broad client table reads of "${normalizedTable}" are disabled. Use role-restricted, branch-scoped /api/erp/query/* endpoints instead.`,
      };
    }
    const assignedRead =
      typeof auth.assignedLocationId === 'string' ? auth.assignedLocationId.trim() : '';
    const isGlobalReader = isGlobalBranchAccess(role, assignedRead);
    if (!isGlobalReader && !assignedRead) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'BRANCH_SCOPE_DENIED',
        reason: `Operator (${role}) has no assigned branch scope; missing branch assignment never grants read access to "${normalizedTable}".`,
      };
    }
    return { allowed: true, statusCode: 200, code: 'OK' };
  }

  // Enforce atomic ERP/Auth endpoints: block generic INSERT/UPDATE/DELETE on ledger, financial, balance, and credential tables
  if (ATOMIC_ERP_ONLY_TABLES.has(normalizedTable)) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'MUTATION_VIA_ATOMIC_ERP_ONLY',
      reason: `Direct mutations to "${normalizedTable}" are disabled. Use the authoritative /api/erp/* or /api/auth/* transactional endpoints.`,
    };
  }

  // Branch isolation check on generic mutations (fail-closed: missing branch NEVER grants global access)
  if (auth.authenticated && !isBootstrap) {
    const assigned =
      typeof auth.assignedLocationId === 'string' ? auth.assignedLocationId.trim() : '';
    const isGlobalUser = isGlobalBranchAccess(role, assigned);
    if (!isGlobalUser) {
      if (!assigned) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'BRANCH_SCOPE_DENIED',
          reason: `Operator (${role}) has no assigned branch scope; missing branch assignment never grants access on "${normalizedTable}".`,
        };
      }
      const targetBranch = String(
        data.locationId || data.branchId || data.fromLocationId || data.originLocationId || ''
      ).trim();
      const existingBranch = String(
        existingData?.locationId ||
          existingData?.branchId ||
          existingData?.fromLocationId ||
          existingData?.originLocationId ||
          ''
      ).trim();
      if (targetBranch && targetBranch !== assigned) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'BRANCH_SCOPE_DENIED',
          reason: `Operator assigned to branch "${assigned}" cannot write to branch "${targetBranch}" on "${normalizedTable}".`,
        };
      }
      if (existingBranch && existingBranch !== assigned) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'BRANCH_SCOPE_DENIED',
          reason: `Operator assigned to branch "${assigned}" cannot modify record belonging to branch "${existingBranch}" on "${normalizedTable}".`,
        };
      }
    }
  }

  // Strictly block UPDATE or DELETE on immutable accounting/stock/audit ledgers
  if ((operation === 'UPDATE' || operation === 'DELETE') && IMMUTABLE_LEDGER_TABLES.has(normalizedTable)) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'IMMUTABLE_LEDGER',
      reason: `Records in "${normalizedTable}" are append-only and cannot be modified or deleted.`,
    };
  }

  // DELETE operations (strict 1:1 parity with firestore.rules)
  if (operation === 'DELETE') {
    if (normalizedTable === 'fabrics') {
      // firestore.rules Rule 3: allow delete: if isManager() || getTerminalRole() == 'inventory_manager';
      if (!managerAllowed && role !== 'inventory_manager') {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Manager, Super Admin, or Inventory Manager privileges required to delete products from "fabrics".',
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    if (SUPER_ADMIN_DELETE_TABLES.has(normalizedTable)) {
      if (!superAdminAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: `Super Admin privileges required to delete records from "${normalizedTable}".`,
        };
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
      if (!isBootstrap) {
        const protectedFabricFields = [
          'stockByLocation',
          'costPrice',
          'avgUnitCost',
          'retailPrice',
          'offerPrice',
          'wholesalePrice',
          'minWholesaleQty',
          'taxRatePercent',
          'tax',
          'taxRate',
          'discountType',
          'discountValue',
          'discount',
          'barcode',
          'sameBarcodeMultiPrice',
          'barcodePriceVariants',
          'colorSizeVariants',
          'variants',
          'priceOptions',
          'supplierId',
          'supplier',
          'locationId',
        ];
        const touchedFabricField = protectedFabricFields.find((f) => {
          if (data[f] === undefined) return false;
          if (f === 'locationId' && operation === 'UPDATE' && existingData) {
            return String(data[f]) !== String(existingData[f]);
          }
          return true;
        });
        if (touchedFabricField) {
          return {
            allowed: false,
            statusCode: 403,
            code: 'MUTATION_VIA_ATOMIC_ERP_ONLY',
            reason: `Authoritative fabric field "${touchedFabricField}" cannot be mutated via generic CRUD for any role. Use the dedicated ERP product/pricing or stock workflow.`,
          };
        }
      }
      if (role === 'auditor') {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Auditor role is read-only and cannot modify inventory.',
        };
      }
      if (operation === 'INSERT' && !managerAllowed && role !== 'inventory_manager') {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Manager or Inventory Manager authority required to create fabric records.',
        };
      }
      if (
        (operation === 'INSERT' || data.name !== undefined) &&
        (typeof data.name !== 'string' ||
          data.name.trim().length === 0 ||
          data.name.length > 200)
      ) {
        return {
          allowed: false,
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          reason: 'Fabric record requires a valid name (1-200 chars).',
        };
      }
      if (data.retailPrice !== undefined && !isValidPrice(Number(data.retailPrice))) {
        return {
          allowed: false,
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          reason: 'Fabric retailPrice must be a non-negative finite number.',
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
        !isValidPrice(Number(data.grandTotal)) ||
        (operation === 'INSERT' && !isValidBranch(data.locationId)) ||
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

    case 'customer_credit_accounts': {
      if (!staffAllowed) {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for customer credit accounts.' };
      }
      const bal = Number(data.outstandingBalance);
      if (typeof data.customerId !== 'string' || !data.customerId.trim() || !Number.isFinite(bal) || bal < 0) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Credit account requires customerId and non-negative outstandingBalance.' };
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
      if (
        operation === 'INSERT' &&
        (typeof data.customerId !== 'string' ||
          !data.customerId.trim() ||
          !isValidPrice(Number(data.amount)) ||
          !['sale_credit', 'payment_received', 'adjustment', 'credit_note_return'].includes(String(data.type || '')))
      ) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Invalid customer credit transaction payload.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'pos_shifts': {
      if (!staffAllowed) {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for POS shift updates.' };
      }
      if (
        typeof data.shiftNumber !== 'string' ||
        !isValidPrice(Number(data.openingFloat)) ||
        (data.locationId !== undefined && data.locationId !== null && !isValidBranch(data.locationId))
      ) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'POS shift requires valid shiftNumber, openingFloat, and locationId.' };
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

    case 'customers':
    case 'suppliers': {
      if (!staffAllowed) {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: `Operational staff session required for ${normalizedTable}.` };
      }
      if (normalizedTable === 'suppliers' && !managerAllowed && role !== 'inventory_manager' && role !== 'accountant') {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Manager, Inventory Manager, or Accountant authority required to create or modify suppliers.',
        };
      }
      if (!isBootstrap) {
        const protectedCustomerFields = [
          'outstandingBalance',
          'creditLimit',
          'totalPurchases',
          'totalPaid',
          'loyaltyPoints',
          'storeCreditBalance',
        ];
        const protectedSupplierFields = [
          'outstandingPayable',
          'paidAmount',
          'totalPurchases',
          'lastPaymentRef',
          'supplierTransactionRefs',
          'balance',
          'apBalance',
        ];
        const protectedFields = normalizedTable === 'customers' ? protectedCustomerFields : protectedSupplierFields;
        const touchedProtected = protectedFields.find((f) => data[f] !== undefined);
        if (touchedProtected) {
          return {
            allowed: false,
            statusCode: 403,
            code: 'MUTATION_VIA_ATOMIC_ERP_ONLY',
            reason: `Authoritative financial field "${touchedProtected}" on "${normalizedTable}" cannot be modified via generic CRUD for any role. Use the authoritative /api/erp/* workflow.`,
          };
        }
        if (
          operation === 'UPDATE' &&
          data.locationId !== undefined &&
          (!existingData || String(data.locationId) !== String(existingData.locationId))
        ) {
          return {
            allowed: false,
            statusCode: 403,
            code: 'BRANCH_SCOPE_DENIED',
            reason: `Branch ownership (locationId) on "${normalizedTable}" cannot be reassigned via generic CRUD.`,
          };
        }
      }
      if (role === 'auditor') {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: `Auditor role is read-only and cannot modify ${normalizedTable}.` };
      }
      if (
        (operation === 'INSERT' || data.name !== undefined) &&
        (typeof data.name !== 'string' || data.name.trim().length === 0 || data.name.length > 150)
      ) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Name is required (1-150 chars).' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'pricing_rules': {
      if (!managerAllowed && role !== 'accountant') {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Manager or Accountant authority required to create or modify pricing_rules.',
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'warehouse_locations': {
      if (!superAdminAllowed && role !== 'branch_admin') {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Admin authority required to modify warehouse_locations.',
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
      if (typeof data.accountNumber !== 'string' || data.accountNumber.length > 50) {
        return {
          allowed: false,
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          reason: 'Invalid bank accountNumber (string, max 50 chars).',
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'float_discrepancy_alerts': {
      if (operation === 'UPDATE' && !managerAllowed) {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Manager privileges required to update float alerts.' };
      }
      if (!staffAllowed) {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for float alerts.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'branch_chats': {
      if (!staffAllowed) {
        return {
          allowed: false,
          statusCode: auth.authenticated ? 403 : 401,
          code: 'RBAC_FORBIDDEN',
          reason: 'Authenticated staff or customer inquiry endpoint required for branch_chats.',
        };
      }
      if (data.customerName !== undefined && (typeof data.customerName !== 'string' || data.customerName.length > 150)) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Invalid customerName length.' };
      }
      if (data.message !== undefined && (typeof data.message !== 'string' || data.message.length > 2000)) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Message exceeds 2000 character limit.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'cheques': {
      if (!staffAllowed) return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for cheques.' };
      if (typeof data.chequeNumber !== 'string' || !isValidPrice(Number(data.amount))) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Cheque requires chequeNumber and non-negative amount.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'hand_exchanges': {
      if (!staffAllowed) return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for hand exchanges.' };
      if (!isValidPrice(Number(data.amount))) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Hand exchange requires valid non-negative amount.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'wholesale_orders': {
      if (!staffAllowed) return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for wholesale orders.' };
      const orderTotal = data.totalAmount ?? data.grandTotal;
      if (typeof data.orderNumber !== 'string' || !isValidPrice(Number(orderTotal))) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Wholesale order requires orderNumber and valid totalAmount/grandTotal.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'purchase_orders': {
      if (!staffAllowed) return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for purchase orders.' };
      const poTotal = data.totalAmount ?? data.total;
      if (typeof data.poNumber !== 'string' || !isValidPrice(Number(poTotal))) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Purchase order requires poNumber and valid totalAmount/total.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'tailoring_orders': {
      if (!staffAllowed) return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for tailoring orders.' };
      if (!isBootstrap) {
        const protectedTailoringFields = [
          'totalAmount',
          'advancePaid',
          'balanceDue',
          'stitchingCharge',
          'materialCharge',
          'actualMaterialCost',
          'materialUnitCostAtConsumption',
          'paymentStatus',
          'locationId',
          'linkedFabricId',
          'fabricMetersConsumed',
          'metersConsumed',
          'materialConsumedMovementId',
          'materialConsumedAt',
        ];
        const touchedProtected = protectedTailoringFields.find((f) => {
          if (data[f] === undefined) return false;
          if (f === 'locationId') {
            if (operation === 'INSERT') return false;
            if (existingData) return String(data[f]) !== String(existingData[f]);
          }
          return true;
        });
        if (touchedProtected) {
          return {
            allowed: false,
            statusCode: 403,
            code: 'MUTATION_VIA_ATOMIC_ERP_ONLY',
            reason: `Authoritative tailoring field "${touchedProtected}" cannot be mutated via generic CRUD for any role. Use the authoritative tailoring workflow.`,
          };
        }
      }
      if (operation === 'INSERT' && !managerAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Manager privileges required to create tailoring orders directly.',
        };
      }
      if (data.status !== undefined) {
        const VALID_TAILORING_STATUSES = new Set([
          'pending',
          'cutting',
          'tailoring',
          'stitching',
          'qc',
          'ready',
          'collected',
          'completed',
          'cancelled',
        ]);
        if (typeof data.status !== 'string' || !VALID_TAILORING_STATUSES.has(data.status)) {
          return {
            allowed: false,
            statusCode: 400,
            code: 'INVALID_TAILORING_STATUS',
            reason: `Invalid tailoring order status "${String(data.status)}".`,
          };
        }
        const FINAL_TAILORING_STATUSES = new Set(['collected', 'completed', 'cancelled']);
        if (!isBootstrap && existingData && FINAL_TAILORING_STATUSES.has(String(existingData.status || '')) && data.status !== existingData.status) {
          return {
            allowed: false,
            statusCode: 409,
            code: 'INVALID_TAILORING_TRANSITION',
            reason: `Cannot transition finalized tailoring order from "${existingData.status}" to "${data.status}".`,
          };
        }
        if (
          !isBootstrap &&
          (data.status === 'completed' || data.status === 'collected' || data.status === 'cancelled') &&
          !managerAllowed &&
          role !== 'tailor_master' &&
          role !== 'cutting_master'
        ) {
          return {
            allowed: false,
            statusCode: 403,
            code: 'RBAC_FORBIDDEN',
            reason: `Role "${role}" cannot set tailoring order status to "${data.status}".`,
          };
        }
      }
      if (
        (data.id !== undefined && !isValidDocId(data.id)) ||
        (data.customerName !== undefined && (typeof data.customerName !== 'string' || data.customerName.trim().length === 0 || data.customerName.length > 150)) ||
        (data.stitchingCharge !== undefined && !isValidPrice(Number(data.stitchingCharge)))
      ) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Tailoring order requires valid ID, customerName (1-150 chars), and stitchingCharge.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'inward_purchase_orders': {
      if (!staffAllowed) return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for inward POs.' };
      if ((data.id !== undefined && !isValidDocId(data.id)) || typeof data.poNumber !== 'string' || data.poNumber.trim().length === 0 || data.poNumber.length > 80) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Inward PO requires valid ID and poNumber (1-80 chars).' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'goods_received_notes': {
      if (!staffAllowed) return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for GRNs.' };
      if ((data.id !== undefined && !isValidDocId(data.id)) || typeof data.grnNumber !== 'string' || data.grnNumber.trim().length === 0 || data.grnNumber.length > 80) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'GRN requires valid ID and grnNumber (1-80 chars).' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'stock_transfer_notes': {
      if (!staffAllowed) return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for STNs.' };
      if ((data.id !== undefined && !isValidDocId(data.id)) || typeof data.stnNumber !== 'string' || data.stnNumber.trim().length === 0 || data.stnNumber.length > 80) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'STN requires valid ID and stnNumber (1-80 chars).' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'stock_transfers': {
      if (!staffAllowed) return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for stock transfers.' };
      if ((data.id !== undefined && !isValidDocId(data.id)) || !isValidBranch(data.fromLocationId) || !isValidBranch(data.toLocationId)) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Stock transfer requires valid ID, fromLocationId, and toLocationId.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'returns': {
      if (!staffAllowed) return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for returns.' };
      if (
        (data.id !== undefined && !isValidDocId(data.id)) ||
        typeof data.returnNumber !== 'string' ||
        data.returnNumber.trim().length === 0 ||
        data.returnNumber.length > 80 ||
        !isValidPrice(Number(data.totalRefundValue))
      ) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Return requires valid ID, returnNumber (1-80 chars), and non-negative totalRefundValue.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'fabric_remnants': {
      if (!staffAllowed) return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for fabric remnants.' };
      const len = Number(data.lengthMeters);
      if ((data.id !== undefined && !isValidDocId(data.id)) || !Number.isFinite(len) || len < 0 || !isValidPrice(Number(data.totalDiscountedPrice))) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Fabric remnant requires valid ID, non-negative lengthMeters, and totalDiscountedPrice.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'inter_branch_settlements': {
      if (!staffAllowed) return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for inter-branch settlements.' };
      if (
        (data.id !== undefined && !isValidDocId(data.id)) ||
        !isValidBranch(data.originLocationId) ||
        !isValidBranch(data.returningLocationId) ||
        !isValidPrice(Number(data.amount))
      ) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Settlement requires valid ID, originLocationId, returningLocationId, and amount.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'supplier_transactions': {
      if (!staffAllowed) return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for supplier transactions.' };
      if (
        (data.id !== undefined && !isValidDocId(data.id)) ||
        typeof data.supplierId !== 'string' ||
        data.supplierId.trim().length === 0 ||
        data.supplierId.length > 128 ||
        !isValidPrice(Number(data.amount))
      ) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Supplier transaction requires valid ID, supplierId, and amount.' };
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

    case 'return_vouchers': {
      if (!staffAllowed) {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for return vouchers.' };
      }
      const totalCredit = Number(data.totalCreditAmount);
      const remBalance = Number(data.remainingBalance);
      const validStatuses = ['active', 'partially_redeemed', 'redeemed', 'voided', 'expired'];
      if (
        (data.id !== undefined && !isValidDocId(data.id)) ||
        typeof data.voucherNumber !== 'string' ||
        data.voucherNumber.length < 6 ||
        data.voucherNumber.length > 40 ||
        !isValidBranch(data.originLocationId) ||
        !isValidPrice(totalCredit) ||
        !Number.isFinite(remBalance) ||
        remBalance < 0 ||
        remBalance > totalCredit ||
        !validStatuses.includes(String(data.status || ''))
      ) {
        return {
          allowed: false,
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          reason: 'Return voucher requires valid ID, voucherNumber (6-40 chars), originLocationId, totalCreditAmount, bounded remainingBalance, and valid status.',
        };
      }
      if (operation === 'UPDATE' && existingData) {
        if (
          data.voucherNumber !== existingData.voucherNumber ||
          data.originLocationId !== existingData.originLocationId ||
          Number(data.totalCreditAmount) !== Number(existingData.totalCreditAmount)
        ) {
          return {
            allowed: false,
            statusCode: 403,
            code: 'IMMUTABLE_FIELD',
            reason: 'Return voucher voucherNumber, originLocationId, and totalCreditAmount are immutable once issued.',
          };
        }
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'system_alerts': {
      if (!staffAllowed) {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required for system alerts.' };
      }
      const validSources = ['security', 'float_discrepancy', 'operational'];
      const validSeverities = ['critical', 'warning', 'upcoming', 'info'];
      const validStatuses = ['active', 'resolved', 'cleared'];
      if (
        (data.id !== undefined && !isValidDocId(data.id)) ||
        !validSources.includes(String(data.sourceType || '')) ||
        typeof data.category !== 'string' ||
        data.category.trim().length === 0 ||
        data.category.length > 60 ||
        !validSeverities.includes(String(data.severity || '')) ||
        !validStatuses.includes(String(data.status || '')) ||
        typeof data.title !== 'string' ||
        data.title.trim().length === 0 ||
        data.title.length > 200 ||
        typeof data.summary !== 'string' ||
        data.summary.length > 500 ||
        (data.details !== undefined && data.details !== null && (typeof data.details !== 'string' || data.details.length > 1500)) ||
        (data.resolutionNotes !== undefined && data.resolutionNotes !== null && (typeof data.resolutionNotes !== 'string' || data.resolutionNotes.length > 600)) ||
        !isValidBranch(data.locationId)
      ) {
        return {
          allowed: false,
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          reason: 'System alert failed Firestore-parity schema & field length checks.',
        };
      }
      if (operation === 'UPDATE' && existingData) {
        if (data.id !== existingData.id || data.sourceType !== existingData.sourceType) {
          return {
            allowed: false,
            statusCode: 403,
            code: 'IMMUTABLE_FIELD',
            reason: 'System alert id and sourceType cannot be modified after creation.',
          };
        }
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'journal_entries': {
      if (!staffAllowed) {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required to post journal entries.' };
      }
      const dr = Number(data.totalDebit);
      const cr = Number(data.totalCredit);
      if (!Number.isFinite(dr) || !Number.isFinite(cr) || Math.abs(dr - cr) > 0.01) {
        return {
          allowed: false,
          statusCode: 400,
          code: 'UNBALANCED_JOURNAL',
          reason: `Double-entry violation: totalDebit (${dr}) must equal totalCredit (${cr}).`,
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'journal_lines': {
      if (!staffAllowed) {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required to post journal lines.' };
      }
      if (!isValidPrice(Number(data.debit)) || !isValidPrice(Number(data.credit))) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Journal line debit and credit must be non-negative finite numbers.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'stock_movements': {
      if (!staffAllowed) {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required to record stock movements.' };
      }
      if (typeof data.fabricId !== 'string' || !data.fabricId.trim() || !Number.isFinite(Number(data.deltaQty))) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Stock movement requires fabricId and finite deltaQty.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'audit_events': {
      if (!staffAllowed) {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Staff session required to append audit events.' };
      }
      if (typeof data.action !== 'string' || !data.action.trim() || typeof data.targetEntity !== 'string') {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Audit event requires action and targetEntity.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'chart_of_accounts':
    case 'fiscal_periods': {
      if (!auth.authenticated || (!isBootstrap && role !== 'super_admin' && role !== 'accountant' && role !== 'branch_admin')) {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Accountant or Admin authority required for Chart of Accounts / Fiscal Periods.' };
      }
      if (normalizedTable === 'fiscal_periods' && !isBootstrap) {
        const prevStatus = String(existingData?.status || '').toLowerCase();
        const nextStatus = data.status !== undefined ? String(data.status).toLowerCase() : prevStatus;
        if (prevStatus === 'closed' && nextStatus !== 'closed') {
          return {
            allowed: false,
            statusCode: 409,
            code: 'FISCAL_PERIOD_REOPEN_FORBIDDEN',
            reason: 'Closed fiscal periods cannot be reopened via generic CRUD.',
          };
        }
        if (data.status !== undefined && nextStatus !== 'open' && nextStatus !== 'closed') {
          return {
            allowed: false,
            statusCode: 400,
            code: 'INVALID_FISCAL_PERIOD_STATUS',
            reason: `Invalid fiscal period status "${String(data.status)}".`,
          };
        }
        if (nextStatus === 'closed' && prevStatus !== 'closed') {
          return {
            allowed: false,
            statusCode: 403,
            code: 'MUTATION_VIA_ATOMIC_ERP_ONLY',
            reason: 'Fiscal periods must be closed via /api/erp/accounting/close-period.',
          };
        }
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'rfqs':
    case 'supplier_quotations': {
      if (!managerAllowed && role !== 'inventory_manager' && role !== 'accountant') {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: `Manager, Inventory Manager, or Accountant authority required to modify "${normalizedTable}".`,
        };
      }
      if (data.id !== undefined && !isValidDocId(data.id)) {
        return {
          allowed: false,
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          reason: `Invalid document id on "${normalizedTable}".`,
        };
      }
      if (operation === 'UPDATE' && existingData) {
        if (
          (data.locationId !== undefined &&
            String(data.locationId || '') !== String(existingData.locationId || '')) ||
          (data.branchId !== undefined &&
            String(data.branchId || '') !== String(existingData.branchId || ''))
        ) {
          return {
            allowed: false,
            statusCode: 403,
            code: 'BRANCH_SCOPE_DENIED',
            reason: `Cannot reassign branch ownership (locationId/branchId) on "${normalizedTable}".`,
          };
        }
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'locations': {
      if (!superAdminAllowed) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Super Admin authority required to modify branch locations.',
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'storefront_orders': {
      if (!staffAllowed || role === 'auditor') {
        return {
          allowed: false,
          statusCode: 403,
          code: 'RBAC_FORBIDDEN',
          reason: 'Operational staff session required to update storefront orders.',
        };
      }
      if (operation !== 'UPDATE') {
        return {
          allowed: false,
          statusCode: 403,
          code: 'MUTATION_VIA_ATOMIC_ERP_ONLY',
          reason: 'Storefront orders cannot be created or deleted via generic CRUD.',
        };
      }
      const allowedOrderKeys = new Set(['id', 'status', 'notes', 'updatedAt']);
      const disallowedKey = Object.keys(data).find((k) => !allowedOrderKeys.has(k));
      if (disallowedKey) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'MUTATION_VIA_ATOMIC_ERP_ONLY',
          reason: `Authoritative storefront order field "${disallowedKey}" cannot be modified via generic CRUD.`,
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'whatsapp_notifications': {
      if (!staffAllowed || role === 'auditor') {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Operational staff session required for WhatsApp logs.' };
      }
      if (typeof data.phoneNumber !== 'string' || !data.phoneNumber.trim() || typeof data.messageText !== 'string') {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'WhatsApp notification requires phoneNumber and messageText.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'whatsapp_campaigns': {
      if (!managerAllowed) {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Manager or Super Admin authority required for WhatsApp campaigns.' };
      }
      if (typeof data.name !== 'string' || !data.name.trim() || typeof data.messageTemplate !== 'string') {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'WhatsApp campaign requires name and messageTemplate.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'whatsapp_crm_rules': {
      if (!managerAllowed && role !== 'accountant') {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Manager or Accountant authority required for WhatsApp CRM rules.' };
      }
      if (typeof data.name !== 'string' || !data.name.trim() || typeof data.triggerType !== 'string') {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'WhatsApp CRM rule requires name and triggerType.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'supplier_payment_reminders': {
      if (!managerAllowed && role !== 'inventory_manager' && role !== 'accountant') {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Manager, Inventory Manager, or Accountant authority required for supplier payment reminders.' };
      }
      if (typeof data.supplierId !== 'string' || !data.supplierId.trim() || !isValidPrice(Number(data.amount ?? 0))) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Supplier payment reminder requires supplierId and non-negative amount.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    case 'vendor_returns': {
      if (!managerAllowed && role !== 'inventory_manager' && role !== 'accountant') {
        return { allowed: false, statusCode: 403, code: 'RBAC_FORBIDDEN', reason: 'Manager, Inventory Manager, or Accountant authority required for vendor returns.' };
      }
      if (typeof data.returnNumber !== 'string' || !data.returnNumber.trim() || typeof data.supplierId !== 'string' || !isValidPrice(Number(data.totalDebitAmount ?? 0))) {
        return { allowed: false, statusCode: 400, code: 'VALIDATION_FAILED', reason: 'Vendor return requires returnNumber, supplierId, and non-negative totalDebitAmount.' };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }

    default: {
      if (!superAdminAllowed) {
        return {
          allowed: false,
          statusCode: auth.authenticated ? 403 : 401,
          code: 'RBAC_FORBIDDEN',
          reason: `Super Admin authority required to write to unclassified table "${normalizedTable}".`,
        };
      }
      return { allowed: true, statusCode: 200, code: 'OK' };
    }
  }
}
