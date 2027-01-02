import { collection, doc, getDocs, setDoc, writeBatch } from 'firebase/firestore';
import { db, ensureAuthReady, waitForTerminalSessionReady, sanitizeFirestorePayload } from './firebase';
import { isFirestoreActive, isMySqlActive, isProductionEnvironment } from './databaseRouter';
import { dispatchMySqlMutation, fetchTableFromMySql, getMySqlSessionToken, getSafeClientDbConfig, queryErpScopeFromServer } from './mysqlAdapter';
import type { AuditEvent } from '../types';

export const ERP_COLLECTIONS = {
  chartOfAccounts: { firestore: 'chartOfAccounts', mysql: 'chart_of_accounts' },
  fiscalPeriods: { firestore: 'fiscalPeriods', mysql: 'fiscal_periods' },
  journalEntries: { firestore: 'journalEntries', mysql: 'journal_entries' },
  journalLines: { firestore: 'journalLines', mysql: 'journal_lines' },
  warehouseLocations: { firestore: 'warehouseLocations', mysql: 'warehouse_locations' },
  stockBalances: { firestore: 'stockBalances', mysql: 'stock_balances' },
  stockMovements: { firestore: 'stockMovements', mysql: 'stock_movements' },
  inventoryCostSnapshots: { firestore: 'inventoryCostSnapshots', mysql: 'inventory_cost_snapshots' },
  rfqs: { firestore: 'rfqs', mysql: 'rfqs' },
  supplierQuotations: { firestore: 'supplierQuotations', mysql: 'supplier_quotations' },
  supplierInvoices: { firestore: 'supplierInvoices', mysql: 'supplier_invoices' },
  paymentAllocations: { firestore: 'paymentAllocations', mysql: 'payment_allocations' },
  auditEvents: { firestore: 'auditEvents', mysql: 'audit_events' },
  syncIdempotencyKeys: { firestore: 'syncIdempotencyKeys', mysql: 'sync_idempotency_keys' },
  pricingRules: { firestore: 'pricingRules', mysql: 'pricing_rules' },
  storefrontOrders: { firestore: 'storefrontOrders', mysql: 'storefront_orders' },
  vendorReturns: { firestore: 'vendorReturns', mysql: 'vendor_returns' },
  supplierPaymentReminders: { firestore: 'supplierPaymentReminders', mysql: 'supplier_payment_reminders' },
  whatsAppNotifications: { firestore: 'whatsAppNotifications', mysql: 'whatsapp_notifications' },
  whatsAppCampaigns: { firestore: 'whatsAppCampaigns', mysql: 'whatsapp_campaigns' },
  whatsAppCrmRules: { firestore: 'whatsAppCrmRules', mysql: 'whatsapp_crm_rules' },
} as const;

export type ErpCollectionKey = keyof typeof ERP_COLLECTIONS;

const STRICTLY_SERVER_ATOMIC_ERP_KEYS = new Set<ErpCollectionKey>([
  'journalEntries',
  'journalLines',
  'stockBalances',
  'stockMovements',
  'inventoryCostSnapshots',
  'auditEvents',
  'syncIdempotencyKeys',
  'paymentAllocations',
  'supplierInvoices',
]);

const OPERATIONAL_VIA_SERVER_KEYS = new Set<ErpCollectionKey>([
  'chartOfAccounts',
  'fiscalPeriods',
  'pricingRules',
  'rfqs',
  'supplierQuotations',
  'storefrontOrders',
  'vendorReturns',
  'supplierPaymentReminders',
  'whatsAppNotifications',
  'whatsAppCampaigns',
  'whatsAppCrmRules',
]);

const OPERATIONS_QUERY_KEYS = new Set<ErpCollectionKey>([
  'rfqs',
  'supplierQuotations',
  'pricingRules',
  'storefrontOrders',
  'vendorReturns',
  'supplierPaymentReminders',
  'whatsAppNotifications',
  'whatsAppCampaigns',
  'whatsAppCrmRules',
]);

export interface OperationalBatchItem {
  op: 'set' | 'delete';
  collection: string;
  docId: string;
  data?: Record<string, any>;
  merge?: boolean;
}

function getClientDbConfigPayload(): Record<string, any> {
  return getSafeClientDbConfig();
}

export async function fetchErpCollection<T>(key: ErpCollectionKey): Promise<T[] | null> {
  const mapping = ERP_COLLECTIONS[key];
  if (isMySqlActive() || isFirestoreActive()) {
    if (key === 'journalEntries' || key === 'journalLines') {
      const res = await queryErpScopeFromServer<{ journalEntries?: any[]; journalLines?: any[] }>(
        '/api/erp/query/ledger',
        { limit: 200 }
      );
      if (!res.success || !res.data) return null;
      return (key === 'journalEntries' ? res.data.journalEntries : res.data.journalLines) as T[] | null;
    }
    if (key === 'stockBalances' || key === 'stockMovements') {
      const res = await queryErpScopeFromServer<{ stockBalances?: any[]; stockMovements?: any[] }>(
        '/api/erp/query/stock',
        { limit: 200 }
      );
      if (!res.success || !res.data) return null;
      return (key === 'stockBalances' ? res.data.stockBalances : res.data.stockMovements) as T[] | null;
    }
    if (key === 'supplierInvoices') {
      const res = await queryErpScopeFromServer<{ supplierInvoices?: any[] }>(
        '/api/erp/query/suppliers',
        { limit: 200 }
      );
      if (!res.success || !res.data) return null;
      return (res.data.supplierInvoices || []) as T[];
    }
    if (key === 'auditEvents') {
      const res = await queryErpScopeFromServer<{ rows?: any[] }>(
        '/api/erp/query/audit-events',
        { limit: 200 }
      );
      if (!res.success || !res.data) return null;
      return (res.data.rows || []) as T[];
    }
    if (OPERATIONS_QUERY_KEYS.has(key)) {
      const res = await queryErpScopeFromServer<Record<string, any>>(
        '/api/erp/query/operations',
        { limit: 200 }
      );
      if (!res.success || !res.data) return null;
      const list = res.data[key];
      return Array.isArray(list) ? (list as T[]) : [];
    }
    if (
      key === 'paymentAllocations' ||
      key === 'inventoryCostSnapshots' ||
      key === 'syncIdempotencyKeys'
    ) {
      // Broad reads of sensitive transactional tables are disabled
      return null;
    }
  }

  if (isMySqlActive()) {
    return fetchTableFromMySql<T>(mapping.mysql);
  }
  if (isFirestoreActive()) {
    try {
      await ensureAuthReady();
      await waitForTerminalSessionReady();
      const snap = await getDocs(collection(db, mapping.firestore));
      if (snap.empty) return [];
      return snap.docs.map((d) => d.data() as T);
    } catch {
      return null;
    }
  }
  return null;
}

export async function commitOperationalOps(
  operations: OperationalBatchItem[],
  auditNote?: string
): Promise<{ success: boolean; appliedCount?: number; error?: string }> {
  const endpoint = isMySqlActive()
    ? '/api/erp/mysql/operational/commit'
    : isFirestoreActive()
    ? '/api/erp/operational/commit'
    : null;

  if (!endpoint) {
    if (isProductionEnvironment()) {
      return { success: false, error: 'Active authoritative backend (MySQL or Firestore) is required.' };
    }
    return { success: true, appliedCount: operations.length };
  }
  if (!operations || operations.length === 0) {
    return { success: true, appliedCount: 0 };
  }
  const res = await callAuthoritativeErpEndpoint<{ appliedCount?: number }>(
    endpoint,
    { operations, ...(auditNote ? { auditNote } : {}) }
  );
  if (!res.success) {
    return { success: false, error: res.error || 'Server rejected operational commit.' };
  }
  return { success: true, appliedCount: res.data?.appliedCount ?? operations.length };
}

export async function commitFirestoreOperationalOps(
  operations: OperationalBatchItem[],
  auditNote?: string
): Promise<{ success: boolean; appliedCount?: number; error?: string }> {
  if (!isFirestoreActive()) {
    return { success: false, error: 'Firestore is not active.' };
  }
  return commitOperationalOps(operations, auditNote);
}

export async function postServerAuditEvent(
  auditEvent: AuditEvent
): Promise<{ success: boolean; status?: string; error?: string }> {
  if (!isMySqlActive() && !isFirestoreActive()) {
    if (isProductionEnvironment()) {
      return {
        success: false,
        error: 'AUTHORITATIVE_BACKEND_REQUIRED: Production audit logging requires MySQL or Firestore backend.',
      };
    }
    return { success: true, status: 'local' };
  }
  const res = await callAuthoritativeErpEndpoint<{ status?: string }>(
    '/api/erp/audit/event',
    { auditEvent }
  );
  if (!res.success) {
    return { success: false, error: res.error || 'Server rejected audit event.' };
  }
  return { success: true, status: res.data?.status };
}

export async function saveErpRecord<T extends Record<string, any>>(
  key: ErpCollectionKey,
  record: T,
  docIdField: string = 'id'
): Promise<boolean> {
  const mapping = ERP_COLLECTIONS[key];
  const docId = String(record[docIdField] || record.idempotencyKey || '');
  if (!docId) return false;

  if (isMySqlActive() || isFirestoreActive()) {
    if (STRICTLY_SERVER_ATOMIC_ERP_KEYS.has(key)) {
      console.error(
        `[ERP Trust Boundary] Direct client saveErpRecord("${key}") is blocked. Use authoritative /api/erp/* transactions.`
      );
      return false;
    }
    if (OPERATIONAL_VIA_SERVER_KEYS.has(key)) {
      const res = await commitOperationalOps([
        {
          op: 'set',
          collection: isMySqlActive() ? mapping.mysql : mapping.firestore,
          docId,
          data: sanitizeFirestorePayload(record),
          merge: true,
        },
      ]);
      if (!res.success) {
        console.error(`[ERP Trust Boundary] Operational commit failed for ${key}/${docId}:`, res.error);
      }
      return res.success;
    }
  }

  if (isMySqlActive()) {
    const res = await dispatchMySqlMutation(mapping.mysql, 'INSERT', record);
    return res.success;
  }

  if (isFirestoreActive()) {
    try {
      await ensureAuthReady();
      await waitForTerminalSessionReady();
      const ref = doc(db, mapping.firestore, docId);
      await setDoc(ref, sanitizeFirestorePayload(record), { merge: true });
      return true;
    } catch (err) {
      console.error(`[Firestore ERP] saveErpRecord(${key}) failed:`, err);
      return false;
    }
  }
  if (isProductionEnvironment()) {
    return false;
  }
  return true;
}

export async function deleteErpRecord(
  key: ErpCollectionKey,
  docId: string
): Promise<boolean> {
  const cleanId = String(docId || '').trim();
  if (!cleanId) return false;
  const mapping = ERP_COLLECTIONS[key];

  if (isMySqlActive() || isFirestoreActive()) {
    if (STRICTLY_SERVER_ATOMIC_ERP_KEYS.has(key)) {
      console.error(`[ERP Trust Boundary] Direct client deleteErpRecord("${key}") is blocked.`);
      return false;
    }
    const res = await commitOperationalOps([
      {
        op: 'delete',
        collection: isMySqlActive() ? mapping.mysql : mapping.firestore,
        docId: cleanId,
      },
    ]);
    return res.success;
  }

  if (isProductionEnvironment()) {
    return false;
  }
  return true;
}

export async function bulkSaveErpRecords<T extends Record<string, any>>(
  key: ErpCollectionKey,
  records: T[],
  docIdField: string = 'id'
): Promise<boolean> {
  if (!records || records.length === 0) return true;
  const mapping = ERP_COLLECTIONS[key];

  if (isMySqlActive() || isFirestoreActive()) {
    if (STRICTLY_SERVER_ATOMIC_ERP_KEYS.has(key)) {
      console.error(
        `[ERP Trust Boundary] Direct client bulkSaveErpRecords("${key}") is blocked. Use authoritative /api/erp/* transactions.`
      );
      return false;
    }
    if (OPERATIONAL_VIA_SERVER_KEYS.has(key)) {
      const targetCollection = isMySqlActive() ? mapping.mysql : mapping.firestore;
      const ops: OperationalBatchItem[] = records
        .map((rec) => {
          const id = String(rec[docIdField] || rec.idempotencyKey || '');
          if (!id) return null;
          return {
            op: 'set' as const,
            collection: targetCollection,
            docId: id,
            data: sanitizeFirestorePayload(rec),
            merge: true,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      if (ops.length === 0) return true;
      for (let i = 0; i < ops.length; i += 150) {
        const res = await commitOperationalOps(ops.slice(i, i + 150));
        if (!res.success) return false;
      }
      return true;
    }
  }

  if (isMySqlActive()) {
    let allOk = true;
    for (const r of records) {
      const res = await dispatchMySqlMutation(mapping.mysql, 'INSERT', r);
      if (!res.success) allOk = false;
    }
    return allOk;
  }

  if (isFirestoreActive()) {
    try {
      await ensureAuthReady();
      await waitForTerminalSessionReady();
      const CHUNK = 350;
      for (let i = 0; i < records.length; i += CHUNK) {
        const chunk = records.slice(i, i + CHUNK);
        const batch = writeBatch(db);
        for (const rec of chunk) {
          const id = String(rec[docIdField] || rec.idempotencyKey || '');
          if (!id) continue;
          batch.set(doc(db, mapping.firestore, id), sanitizeFirestorePayload(rec), { merge: true });
        }
        await batch.commit();
      }
      return true;
    } catch (err) {
      console.error(`[Firestore ERP] bulkSaveErpRecords(${key}) failed:`, err);
      return false;
    }
  }
  if (isProductionEnvironment()) {
    return false;
  }
  return true;
}

/**
 * Calls authoritative transactional backend `/api/erp/*` route for both MySQL and Firestore active providers.
 */
export async function callAuthoritativeErpEndpoint<T = any>(
  endpoint: string,
  payload: Record<string, any>,
  overrideToken?: string
): Promise<{ executed: boolean; success: boolean; data?: T; error?: string; conflict?: boolean }> {
  if (!isMySqlActive() && !isFirestoreActive()) {
    if (isProductionEnvironment()) {
      return {
        executed: false,
        success: false,
        error:
          'AUTHORITATIVE_BACKEND_REQUIRED: Production financial and inventory transactions require an active MySQL or Firestore backend.',
      };
    }
    return { executed: false, success: true };
  }

  const config = getClientDbConfigPayload();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  const token = getMySqlSessionToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (overrideToken) headers['x-erp-override'] = overrideToken;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ ...payload, config }),
      signal: AbortSignal.timeout(20000),
    });
    const parsed = await res.json();
    if (res.ok && parsed.success) {
      return { executed: true, success: true, data: parsed as T };
    }
    return {
      executed: true,
      success: false,
      error: parsed?.error || `Server error (${res.status})`,
      conflict: res.status === 409,
    };
  } catch (err: any) {
    const isTimeout =
      err?.name === 'TimeoutError' ||
      err?.name === 'AbortError' ||
      String(err?.message || '').toLowerCase().includes('timed out');
    return {
      executed: true,
      success: false,
      error: isTimeout
        ? 'The database transaction took too long and timed out. Check your database latency and retry safely (duplicate charges are prevented by the invoice idempotency key).'
        : err?.message || 'Authoritative ERP endpoint unreachable',
    };
  }
}

/**
 * Legacy MySQL-specific wrapper preserved for backward compatibility.
 * New transactional callers should use `callAuthoritativeErpEndpoint`.
 */
export async function callMySqlTransactionalEndpoint<T = any>(
  endpoint: string,
  payload: Record<string, any>,
  overrideToken?: string
): Promise<{ executed: boolean; success: boolean; data?: T; error?: string; conflict?: boolean }> {
  if (!isMySqlActive()) {
    return { executed: false, success: true };
  }
  return callAuthoritativeErpEndpoint<T>(endpoint, payload, overrideToken);
}
