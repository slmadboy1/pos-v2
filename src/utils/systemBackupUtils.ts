/**
 * Canonical System Backup, Export & Restore Utilities
 *
 * Single source of truth mapping backup JSON snapshot keys to MySQL tables
 * and Firestore collections, with strict credential redaction and
 * prototype-pollution guards.
 */

export interface BackupTableMapping {
  jsonKey: string;
  mysqlTable: string;
  firestoreCollection: string;
  idField: string;
  group:
    | 'catalog'
    | 'sales'
    | 'customers'
    | 'suppliers'
    | 'treasury'
    | 'accounting'
    | 'operations'
    | 'system';
  label: string;
  preserveOnReplace?: boolean;
}

/**
 * Canonical mapping for every operational & configuration dataset included
 * in full system backups. Sensitive credential vaults (staff_credentials_private,
 * terminal_sessions, erp_bootstrap_state, schema_migrations) are intentionally
 * excluded so backups never expose passwords, PIN hashes, or DB secrets.
 */
export const SYSTEM_BACKUP_MAPPINGS: readonly BackupTableMapping[] = [
  { jsonKey: 'locations', mysqlTable: 'locations', firestoreCollection: 'locations', idField: 'id', group: 'system', label: 'Locations / Branches', preserveOnReplace: true },
  { jsonKey: 'staffUsers', mysqlTable: 'staff_users', firestoreCollection: 'staffUsers', idField: 'id', group: 'system', label: 'Staff Accounts', preserveOnReplace: true },
  { jsonKey: 'warehouseLocations', mysqlTable: 'warehouse_locations', firestoreCollection: 'warehouseLocations', idField: 'id', group: 'catalog', label: 'Warehouse Locations' },
  { jsonKey: 'fabrics', mysqlTable: 'fabrics', firestoreCollection: 'fabrics', idField: 'id', group: 'catalog', label: 'Fabrics / Products' },
  { jsonKey: 'fabricRemnants', mysqlTable: 'fabric_remnants', firestoreCollection: 'fabricRemnants', idField: 'id', group: 'catalog', label: 'Fabric Remnants' },
  { jsonKey: 'stockBalances', mysqlTable: 'stock_balances', firestoreCollection: 'stockBalances', idField: 'id', group: 'catalog', label: 'Stock Balances' },
  { jsonKey: 'stockMovements', mysqlTable: 'stock_movements', firestoreCollection: 'stockMovements', idField: 'id', group: 'catalog', label: 'Stock Movements' },
  { jsonKey: 'inventoryCostSnapshots', mysqlTable: 'inventory_cost_snapshots', firestoreCollection: 'inventoryCostSnapshots', idField: 'id', group: 'catalog', label: 'Cost Snapshots' },
  { jsonKey: 'pricingRules', mysqlTable: 'pricing_rules', firestoreCollection: 'pricingRules', idField: 'id', group: 'catalog', label: 'Pricing Rules' },
  { jsonKey: 'customers', mysqlTable: 'customers', firestoreCollection: 'customers', idField: 'id', group: 'customers', label: 'Customers' },
  { jsonKey: 'customerCreditAccounts', mysqlTable: 'customer_credit_accounts', firestoreCollection: 'customerCreditAccounts', idField: 'customerId', group: 'customers', label: 'Customer Credit Accounts' },
  { jsonKey: 'customerCreditTxs', mysqlTable: 'customer_credit_txs', firestoreCollection: 'customerCreditTxs', idField: 'id', group: 'customers', label: 'Customer Credit Ledger' },
  { jsonKey: 'suppliers', mysqlTable: 'suppliers', firestoreCollection: 'suppliers', idField: 'id', group: 'suppliers', label: 'Suppliers' },
  { jsonKey: 'supplierTransactions', mysqlTable: 'supplier_transactions', firestoreCollection: 'supplierTransactions', idField: 'id', group: 'suppliers', label: 'Supplier Transactions' },
  { jsonKey: 'supplierPaymentReminders', mysqlTable: 'supplier_payment_reminders', firestoreCollection: 'supplierPaymentReminders', idField: 'id', group: 'suppliers', label: 'Supplier Reminders' },
  { jsonKey: 'vendorReturns', mysqlTable: 'vendor_returns', firestoreCollection: 'vendorReturns', idField: 'id', group: 'suppliers', label: 'Vendor Returns' },
  { jsonKey: 'rfqs', mysqlTable: 'rfqs', firestoreCollection: 'rfqs', idField: 'id', group: 'suppliers', label: 'RFQs' },
  { jsonKey: 'supplierQuotations', mysqlTable: 'supplier_quotations', firestoreCollection: 'supplierQuotations', idField: 'id', group: 'suppliers', label: 'Supplier Quotations' },
  { jsonKey: 'purchaseOrders', mysqlTable: 'purchase_orders', firestoreCollection: 'purchaseOrders', idField: 'id', group: 'suppliers', label: 'Purchase Orders' },
  { jsonKey: 'inwardPurchaseOrders', mysqlTable: 'inward_purchase_orders', firestoreCollection: 'inwardPurchaseOrders', idField: 'id', group: 'suppliers', label: 'Inward POs' },
  { jsonKey: 'goodsReceivedNotes', mysqlTable: 'goods_received_notes', firestoreCollection: 'goodsReceivedNotes', idField: 'id', group: 'suppliers', label: 'GRNs' },
  { jsonKey: 'supplierInvoices', mysqlTable: 'supplier_invoices', firestoreCollection: 'supplierInvoices', idField: 'id', group: 'suppliers', label: 'Supplier Invoices' },
  { jsonKey: 'paymentAllocations', mysqlTable: 'payment_allocations', firestoreCollection: 'paymentAllocations', idField: 'id', group: 'suppliers', label: 'Payment Allocations' },
  { jsonKey: 'sales', mysqlTable: 'sales', firestoreCollection: 'sales', idField: 'id', group: 'sales', label: 'Sales Invoices' },
  { jsonKey: 'returns', mysqlTable: 'returns', firestoreCollection: 'returns', idField: 'id', group: 'sales', label: 'Returns & Exchanges' },
  { jsonKey: 'returnVouchers', mysqlTable: 'return_vouchers', firestoreCollection: 'returnVouchers', idField: 'id', group: 'sales', label: 'Return Vouchers' },
  { jsonKey: 'wholesaleOrders', mysqlTable: 'wholesale_orders', firestoreCollection: 'wholesaleOrders', idField: 'id', group: 'sales', label: 'Wholesale Orders' },
  { jsonKey: 'storefrontOrders', mysqlTable: 'storefront_orders', firestoreCollection: 'storefrontOrders', idField: 'id', group: 'sales', label: 'Storefront Orders' },
  { jsonKey: 'bankAccounts', mysqlTable: 'bank_accounts', firestoreCollection: 'bankAccounts', idField: 'id', group: 'treasury', label: 'Bank Accounts' },
  { jsonKey: 'cheques', mysqlTable: 'cheques', firestoreCollection: 'cheques', idField: 'id', group: 'treasury', label: 'Cheques' },
  { jsonKey: 'cashTransactions', mysqlTable: 'cash_transactions', firestoreCollection: 'cashTransactions', idField: 'id', group: 'treasury', label: 'Cash Transactions' },
  { jsonKey: 'handExchanges', mysqlTable: 'hand_exchanges', firestoreCollection: 'handExchanges', idField: 'id', group: 'treasury', label: 'Hand Exchanges' },
  { jsonKey: 'chartOfAccounts', mysqlTable: 'chart_of_accounts', firestoreCollection: 'chartOfAccounts', idField: 'id', group: 'accounting', label: 'Chart of Accounts' },
  { jsonKey: 'fiscalPeriods', mysqlTable: 'fiscal_periods', firestoreCollection: 'fiscalPeriods', idField: 'id', group: 'accounting', label: 'Fiscal Periods' },
  { jsonKey: 'journalEntries', mysqlTable: 'journal_entries', firestoreCollection: 'journalEntries', idField: 'id', group: 'accounting', label: 'Journal Entries' },
  { jsonKey: 'journalLines', mysqlTable: 'journal_lines', firestoreCollection: 'journalLines', idField: 'id', group: 'accounting', label: 'Journal Lines' },
  { jsonKey: 'tailoringOrders', mysqlTable: 'tailoring_orders', firestoreCollection: 'tailoringOrders', idField: 'id', group: 'operations', label: 'Tailoring Orders' },
  { jsonKey: 'stockTransferNotes', mysqlTable: 'stock_transfer_notes', firestoreCollection: 'stockTransferNotes', idField: 'id', group: 'operations', label: 'Stock Transfer Notes' },
  { jsonKey: 'stockTransfers', mysqlTable: 'stock_transfers', firestoreCollection: 'stockTransfers', idField: 'id', group: 'operations', label: 'Stock Transfers' },
  { jsonKey: 'interBranchSettlements', mysqlTable: 'inter_branch_settlements', firestoreCollection: 'interBranchSettlements', idField: 'id', group: 'operations', label: 'Inter-Branch Settlements' },
  { jsonKey: 'shifts', mysqlTable: 'pos_shifts', firestoreCollection: 'posShifts', idField: 'id', group: 'operations', label: 'POS Shifts' },
  { jsonKey: 'dayClosingReports', mysqlTable: 'day_closing_reports', firestoreCollection: 'dayClosingReports', idField: 'id', group: 'operations', label: 'Day Closing Reports' },
  { jsonKey: 'floatDiscrepancyAlerts', mysqlTable: 'float_discrepancy_alerts', firestoreCollection: 'floatDiscrepancyAlerts', idField: 'id', group: 'operations', label: 'Float Discrepancy Alerts' },
  { jsonKey: 'systemAlerts', mysqlTable: 'system_alerts', firestoreCollection: 'systemAlerts', idField: 'id', group: 'operations', label: 'System Alerts' },
  { jsonKey: 'branchChats', mysqlTable: 'branch_chats', firestoreCollection: 'branchChats', idField: 'id', group: 'operations', label: 'Branch Chats' },
  { jsonKey: 'storefrontSessions', mysqlTable: 'storefront_sessions', firestoreCollection: 'storefrontSessions', idField: 'id', group: 'operations', label: 'Storefront Sessions' },
  { jsonKey: 'whatsAppNotifications', mysqlTable: 'whatsapp_notifications', firestoreCollection: 'whatsAppNotifications', idField: 'id', group: 'operations', label: 'WhatsApp Logs' },
  { jsonKey: 'whatsAppCampaigns', mysqlTable: 'whatsapp_campaigns', firestoreCollection: 'whatsAppCampaigns', idField: 'id', group: 'operations', label: 'WhatsApp Campaigns' },
  { jsonKey: 'whatsAppCrmRules', mysqlTable: 'whatsapp_crm_rules', firestoreCollection: 'whatsAppCrmRules', idField: 'id', group: 'operations', label: 'WhatsApp CRM Rules' },
  { jsonKey: 'activityLogs', mysqlTable: 'activity_logs', firestoreCollection: 'activityLogs', idField: 'id', group: 'system', label: 'Activity Logs' },
  { jsonKey: 'auditEvents', mysqlTable: 'audit_events', firestoreCollection: 'auditEvents', idField: 'id', group: 'system', label: 'Audit Events' },
] as const;

export const ALLOWED_BACKUP_MYSQL_TABLES = new Set<string>([
  'store_settings',
  ...SYSTEM_BACKUP_MAPPINGS.map((m) => m.mysqlTable),
]);

export const FORBIDDEN_BACKUP_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function stripPrototypePollutionDeep<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripPrototypePollutionDeep(item)) as unknown as T;
  }
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(value as Record<string, any>)) {
    if (FORBIDDEN_BACKUP_KEYS.has(k)) continue;
    clean[k] = stripPrototypePollutionDeep(v);
  }
  return clean as T;
}

export function sanitizeStaffUserForBackup<T extends Record<string, any>>(user: T): Omit<T, 'password' | 'pin' | 'passwordHash' | 'pinHash' | 'credentialSalt'> {
  const copy = { ...(user || {}) } as Record<string, any>;
  delete copy.password;
  delete copy.pin;
  delete copy.passwordHash;
  delete copy.pinHash;
  delete copy.credentialSalt;
  delete copy.sessionToken;
  return copy as any;
}

export function sanitizeStoreSettingsForBackup<T extends Record<string, any>>(settings: T): T {
  if (!settings || typeof settings !== 'object') return settings;
  const copy: Record<string, any> = { ...settings };
  if (copy.databaseConfig && typeof copy.databaseConfig === 'object') {
    copy.databaseConfig = {
      ...copy.databaseConfig,
      password: '',
      connectionUri:
        typeof copy.databaseConfig.connectionUri === 'string' && copy.databaseConfig.connectionUri
          ? copy.databaseConfig.connectionUri.replace(/:([^:@]+)@/, ':***@')
          : '',
    };
  }
  if (copy.dummyAdminSettings && typeof copy.dummyAdminSettings === 'object') {
    copy.dummyAdminSettings = {
      ...copy.dummyAdminSettings,
      password: '',
      pin: '',
    };
  }
  if (copy.whatsAppSettings && typeof copy.whatsAppSettings === 'object') {
    const waCopy = { ...copy.whatsAppSettings };
    delete waCopy.metaAccessToken;
    delete waCopy.twilioAuthToken;
    delete waCopy.customWebhookSecret;
    copy.whatsAppSettings = waCopy;
  }
  return copy as T;
}

export function mergePreservedStoreSettings<T extends Record<string, any>>(
  imported: T,
  live: Partial<T> | null | undefined
): T {
  const safeImported = stripPrototypePollutionDeep(imported || ({} as T));
  const merged: Record<string, any> = { ...(safeImported as Record<string, any>) };
  const liveDb = (live as any)?.databaseConfig;
  const importedDb = merged.databaseConfig;
  // Never let a redacted or foreign backup silently overwrite live DB authority/credentials
  if (liveDb && typeof liveDb === 'object') {
    merged.databaseConfig = { ...liveDb };
  } else if (importedDb && typeof importedDb === 'object') {
    const uri = typeof importedDb.connectionUri === 'string' ? importedDb.connectionUri : '';
    merged.databaseConfig = {
      ...importedDb,
      password: importedDb.password || '',
      connectionUri: uri.includes(':***@') ? '' : uri,
    };
  }

  const liveDummy = (live as any)?.dummyAdminSettings;
  if (merged.dummyAdminSettings && typeof merged.dummyAdminSettings === 'object' && liveDummy && typeof liveDummy === 'object') {
    merged.dummyAdminSettings = {
      ...merged.dummyAdminSettings,
      password: merged.dummyAdminSettings.password || liveDummy.password || '',
      pin: merged.dummyAdminSettings.pin || liveDummy.pin || '',
    };
  }
  return merged as T;
}

export function sanitizeBackupForExport(rawSnapshot: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {
    version: rawSnapshot.version || '2.7',
    exportedAt: rawSnapshot.exportedAt || new Date().toISOString(),
    sourceBackend: rawSnapshot.sourceBackend || 'local',
  };
  if (rawSnapshot.storeSettings && typeof rawSnapshot.storeSettings === 'object') {
    out.storeSettings = sanitizeStoreSettingsForBackup(rawSnapshot.storeSettings);
  }
  if (rawSnapshot.chequeManagerSettings && typeof rawSnapshot.chequeManagerSettings === 'object') {
    out.chequeManagerSettings = stripPrototypePollutionDeep(rawSnapshot.chequeManagerSettings);
  }
  for (const m of SYSTEM_BACKUP_MAPPINGS) {
    const list = Array.isArray(rawSnapshot[m.jsonKey]) ? rawSnapshot[m.jsonKey] : [];
    out[m.jsonKey] = m.jsonKey === 'staffUsers'
      ? list.map((u: any) => sanitizeStaffUserForBackup(u))
      : list;
  }
  return out;
}

export interface BackupSnapshotSummary {
  version: string;
  exportedAt: string | null;
  sourceBackend: string;
  totalRecords: number;
  includedSections: number;
  hasStoreSettings: boolean;
  hasChequeManagerSettings: boolean;
  groupTotals: Record<BackupTableMapping['group'], number>;
  sectionCounts: Array<{ key: string; label: string; group: BackupTableMapping['group']; count: number }>;
  warnings: string[];
}

export function summarizeBackupSnapshot(parsed: Record<string, any>): BackupSnapshotSummary {
  const groupTotals: Record<BackupTableMapping['group'], number> = {
    catalog: 0,
    sales: 0,
    customers: 0,
    suppliers: 0,
    treasury: 0,
    accounting: 0,
    operations: 0,
    system: 0,
  };
  const sectionCounts: BackupSnapshotSummary['sectionCounts'] = [];
  let totalRecords = 0;
  let includedSections = 0;

  for (const m of SYSTEM_BACKUP_MAPPINGS) {
    if (Array.isArray(parsed?.[m.jsonKey])) {
      const count = parsed[m.jsonKey].length;
      includedSections += 1;
      totalRecords += count;
      groupTotals[m.group] += count;
      if (count > 0) {
        sectionCounts.push({ key: m.jsonKey, label: m.label, group: m.group, count });
      }
    }
  }

  const warnings: string[] = [];
  if (!parsed?.version) {
    warnings.push('Backup metadata version is missing (legacy snapshot).');
  }
  if (parsed?.storeSettings?.databaseConfig && !parsed.storeSettings.databaseConfig.password) {
    warnings.push('Active database connection credentials will be kept safely unchanged.');
  }
  if (Array.isArray(parsed?.staffUsers) && parsed.staffUsers.length > 0) {
    warnings.push('Existing staff login passwords and PINs are preserved during restore.');
  }
  if (totalRecords === 0 && !parsed?.storeSettings) {
    warnings.push('This file contains 0 records and no store settings.');
  }

  return {
    version: String(parsed?.version || 'legacy'),
    exportedAt: typeof parsed?.exportedAt === 'string' ? parsed.exportedAt : null,
    sourceBackend: typeof parsed?.sourceBackend === 'string' ? parsed.sourceBackend : 'unknown',
    totalRecords,
    includedSections,
    hasStoreSettings: Boolean(parsed?.storeSettings && typeof parsed.storeSettings === 'object'),
    hasChequeManagerSettings: Boolean(
      parsed?.chequeManagerSettings && typeof parsed.chequeManagerSettings === 'object'
    ),
    groupTotals,
    sectionCounts,
    warnings,
  };
}

export function buildSystemBackupFilename(source?: string, now: Date = new Date()): string {
  const datePart = now.toISOString().slice(0, 19).replace(/[:.]/g, '-');
  const suffix = source && source !== 'local' ? `_${source}` : '';
  return `textile_suite_backup${suffix}_${datePart}.json`;
}

/**
 * Unwrap a MySQL store_settings row into a plain StoreSettings object.
 */
export function unwrapMysqlStoreSettingsRow(row: Record<string, any> | null | undefined): Record<string, any> | null {
  if (!row || typeof row !== 'object') return null;
  let settings: Record<string, any> = {};
  const rawJson = row.settingsJson ?? row.settings_json;
  if (typeof rawJson === 'string' && rawJson.trim().startsWith('{')) {
    try {
      settings = JSON.parse(rawJson);
    } catch {
      settings = {};
    }
  } else if (rawJson && typeof rawJson === 'object') {
    settings = { ...rawJson };
  }
  let featureModules = row.featureModules ?? row.feature_modules;
  if (typeof featureModules === 'string' && featureModules.trim().startsWith('{')) {
    try {
      featureModules = JSON.parse(featureModules);
    } catch {}
  }
  if (featureModules && typeof featureModules === 'object') {
    settings.featureModules = featureModules;
  }
  return sanitizeStoreSettingsForBackup(settings);
}

/**
 * Prepare a cheque object for MySQL upsert (mapping nested reminderConfig / attachments
 * to the canonical migration_009 JSON columns).
 */
export function mapRecordForMysqlBackupRestore(
  mysqlTable: string,
  rawRecord: Record<string, any>
): Record<string, any> {
  const clean = stripPrototypePollutionDeep({ ...(rawRecord || {}) });
  if (mysqlTable === 'staff_users') {
    return sanitizeStaffUserForBackup(clean);
  }
  if (mysqlTable === 'cheques') {
    if ('reminderConfig' in clean && clean.reminderConfig !== undefined) {
      clean.reminderConfigJson =
        clean.reminderConfig === null
          ? null
          : typeof clean.reminderConfig === 'string'
          ? clean.reminderConfig
          : JSON.stringify(clean.reminderConfig);
    }
    if ('attachments' in clean && clean.attachments !== undefined) {
      clean.attachmentsJson =
        clean.attachments === null
          ? null
          : typeof clean.attachments === 'string'
          ? clean.attachments
          : JSON.stringify(clean.attachments);
    }
    if ('isOwnCheque' in clean) clean.isOwnCheque = clean.isOwnCheque === false || clean.isOwnCheque === 0 ? 0 : 1;
    if ('isArchived' in clean) clean.isArchived = clean.isArchived === true || clean.isArchived === 1 ? 1 : 0;
  }
  return clean;
}
