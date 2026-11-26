import { collection, doc, getDocs, setDoc, writeBatch } from 'firebase/firestore';
import { db, ensureAuthReady, waitForTerminalSessionReady, sanitizeFirestorePayload } from './firebase';
import { isFirestoreActive, isMySqlActive } from './databaseRouter';
import { dispatchMySqlMutation, fetchTableFromMySql, getMySqlSessionToken } from './mysqlAdapter';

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
} as const;

export type ErpCollectionKey = keyof typeof ERP_COLLECTIONS;

export async function fetchErpCollection<T>(key: ErpCollectionKey): Promise<T[] | null> {
  const mapping = ERP_COLLECTIONS[key];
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

export async function saveErpRecord<T extends Record<string, any>>(
  key: ErpCollectionKey,
  record: T,
  docIdField: string = 'id'
): Promise<boolean> {
  const mapping = ERP_COLLECTIONS[key];
  const docId = String(record[docIdField] || record.idempotencyKey || '');
  if (!docId) return false;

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
    } catch {
      return false;
    }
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
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Calls transactional backend `/api/erp/*` route when MySQL is active, returning the authoritative result.
 * In Firestore mode, returns `{ skipped: true }` so the atomic Firestore batch commits directly.
 */
export async function callMySqlTransactionalEndpoint<T = any>(
  endpoint: string,
  payload: Record<string, any>,
  overrideToken?: string
): Promise<{ executed: boolean; success: boolean; data?: T; error?: string; conflict?: boolean }> {
  if (!isMySqlActive()) {
    return { executed: false, success: true };
  }

  let config: any = undefined;
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem('textile_settings') : null;
    if (raw) {
      config = JSON.parse(raw)?.databaseConfig;
    }
  } catch {}

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getMySqlSessionToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (overrideToken) headers['x-erp-override'] = overrideToken;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...payload, config }),
      signal: AbortSignal.timeout(8000),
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
    return {
      executed: true,
      success: false,
      error: err?.message || 'MySQL transactional endpoint unreachable',
    };
  }
}
