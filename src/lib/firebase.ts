import { initializeApp, getApps } from 'firebase/app';
import {
  initializeFirestore,
  getFirestore,
  collection,
  doc,
  getDocs,
  getDocsFromServer,
  getDoc,
  getDocFromServer,
  getDocFromCache,
  setDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  setLogLevel,
  runTransaction,
  increment,
  query,
  where,
} from 'firebase/firestore';
import { getAuth, signInAnonymously } from 'firebase/auth';
import {
  isFirestoreActive,
  isMySqlActive,
  recordBlockedCrossDatabaseAttempt,
  getActiveDatabaseProvider,
  setFirebaseAuthorityMetadata,
} from './databaseRouter';
import { getMySqlSessionToken } from './mysqlAdapter';
import {
  FabricItem,
  StaffUser,
  StoreSettings,
  SaleTransaction,
  PosShift,
  FloatDiscrepancyAlert,
  BranchChatInquiry,
  CustomerCreditAccount,
  CustomerCreditTransaction,
  BankAccount,
  CashTransaction,
  Customer,
  Supplier,
  FabricRemnant,
  TailoringOrder,
  ChequeRecord,
  HandExchange,
  WholesaleOrder,
  PurchaseOrder,
  InwardPurchaseOrder,
  GoodsReceivedNote,
  StockTransfer,
  StockTransferNote,
  ReturnExchangeRecord,
  DayClosingZReport,
  InterBranchSettlementEntry,
  SupplierTransaction,
  ActivityLog,
  StorefrontVisitorSession,
  ReturnVoucher,
  SystemAlertRecord,
  StaffPrivateCredentialRecord,
  ChartOfAccount,
  FiscalPeriod,
  StockBalance,
  StockMovement,
  JournalEntry,
  JournalLine,
  SupplierInvoice,
  PaymentAllocation,
  RfqRecord,
  SupplierQuotation,
  AuditEvent,
  SyncIdempotencyRecord,
} from '../types';

// Silence internal Firestore SDK retry and transient connection warnings so browser stays clean
setLogLevel('silent');

export function isValidFirebaseClientConfig(cfg: any): boolean {
  if (!cfg || typeof cfg !== 'object') return false;
  const projectId = String(cfg.projectId || '').trim();
  const apiKey = String(cfg.apiKey || '').trim();
  if (!projectId || !apiKey) return false;
  const lowerProj = projectId.toLowerCase();
  const lowerKey = apiKey.toLowerCase();
  if (
    lowerProj === 'remixed-project-id' ||
    lowerProj.includes('placeholder') ||
    lowerKey.includes('placeholder')
  ) {
    return false;
  }
  return true;
}

function createFirestoreInstance(appInstance: ReturnType<typeof initializeApp>, cfg: any) {
  const rawId = cfg?.firestoreDatabaseId;
  const databaseId = rawId && rawId !== '(default)' ? rawId : undefined;
  try {
    return databaseId
      ? initializeFirestore(appInstance, { experimentalAutoDetectLongPolling: true }, databaseId)
      : initializeFirestore(appInstance, { experimentalAutoDetectLongPolling: true });
  } catch (_err) {
    try {
      return databaseId ? getFirestore(appInstance, databaseId) : getFirestore(appInstance);
    } catch {
      return getFirestore(appInstance);
    }
  }
}

let activeFirebaseConfig: Record<string, any> | null = null;

export function getActiveFirebaseConfig(): Record<string, any> | null {
  return activeFirebaseConfig ? { ...activeFirebaseConfig } : null;
}

let appInstance: ReturnType<typeof initializeApp> | null = null;

export let db: ReturnType<typeof getFirestore> = null as unknown as ReturnType<typeof getFirestore>;

export let auth: ReturnType<typeof getAuth> = null as unknown as ReturnType<typeof getAuth>;

let authInitPromise: Promise<any> | null = null;
let serverConfigLoadPromise: Promise<boolean> | null = null;

export function reinitializeFirebaseFromConfig(cfg: any): boolean {
  if (!isValidFirebaseClientConfig(cfg)) return false;
  try {
    activeFirebaseConfig = { ...cfg };
    setFirebaseAuthorityMetadata({
      projectId: cfg.projectId,
      firestoreDatabaseId: cfg.firestoreDatabaseId,
    });
    const existingSameProject = getApps().find((a) => a.options?.projectId === cfg.projectId);
    appInstance =
      existingSameProject ||
      (getApps().length === 0
        ? initializeApp(cfg)
        : initializeApp(cfg, `erp-${cfg.projectId}-${Date.now()}`));
    db = createFirestoreInstance(appInstance, cfg);
    auth = getAuth(appInstance);
    authInitPromise = null;
    return true;
  } catch (err) {
    console.warn('[Firebase Client] Dynamic initialization notice:', err);
    return false;
  }
}

const isVitestRuntime =
  (typeof process !== 'undefined' && Boolean(process.env?.VITEST)) ||
  Boolean((import.meta as any)?.vitest);

export function resetFirebaseClientState(): void {
  activeFirebaseConfig = null;
  appInstance = null;
  db = null as unknown as ReturnType<typeof getFirestore>;
  auth = null as unknown as ReturnType<typeof getAuth>;
  authInitPromise = null;
  terminalSessionSyncPromise = null;
  terminalSessionSynced = false;
  setFirebaseAuthorityMetadata({});
}

export const CLIENT_FIREBASE_STORAGE_KEY = 'textile_client_firebase_config';

export function getStoredClientFirebaseConfig(): any {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CLIENT_FIREBASE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isValidFirebaseClientConfig(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function setStoredClientFirebaseConfig(cfg: any): void {
  if (typeof window === 'undefined') return;
  try {
    if (isValidFirebaseClientConfig(cfg)) {
      localStorage.setItem(CLIENT_FIREBASE_STORAGE_KEY, JSON.stringify(cfg));
    }
  } catch {}
}

export function clearStoredClientFirebaseConfig(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(CLIENT_FIREBASE_STORAGE_KEY);
  } catch {}
}

export function initializeFirebaseFromServer(forceRefresh = false): Promise<boolean> {
  if (typeof window === 'undefined' || isVitestRuntime || typeof fetch !== 'function') {
    return Promise.resolve(false);
  }
  if (!forceRefresh && activeFirebaseConfig && db) {
    return Promise.resolve(true);
  }
  if (!forceRefresh && serverConfigLoadPromise) {
    return serverConfigLoadPromise;
  }
  serverConfigLoadPromise = (async () => {
    const delays = [500, 1200];
    try {
      for (let attempt = 0; attempt <= delays.length; attempt += 1) {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 10000) : null;
        try {
          const res = await fetch('/api/system/firebase-web-config', {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store',
            ...(controller ? { signal: controller.signal } : {}),
          });
          if (timer) clearTimeout(timer);
          if (!res.ok) {
            if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < delays.length) {
              await new Promise((r) => setTimeout(r, delays[attempt]));
              continue;
            }
            const stored = getStoredClientFirebaseConfig();
            if (stored && isValidFirebaseClientConfig(stored)) {
              const ok = reinitializeFirebaseFromConfig(stored);
              if (ok && isFirestoreActive()) {
                void ensureAuthReady();
                void testConnection();
              }
              return ok;
            }
            return false;
          }
          const data = await res.json();
          if (data?.configured && data?.config && isValidFirebaseClientConfig(data.config)) {
            const ok = reinitializeFirebaseFromConfig(data.config);
            if (ok && isFirestoreActive()) {
              void ensureAuthReady();
              void testConnection();
            }
            return ok;
          }
          // Server explicitly confirmed no Firebase configuration is present:
          // clear any stale browser-cached project config instead of silently reconnecting.
          clearStoredClientFirebaseConfig();
          resetFirebaseClientState();
          return false;
        } catch {
          if (timer) clearTimeout(timer);
          if (attempt < delays.length) {
            await new Promise((r) => setTimeout(r, delays[attempt]));
            continue;
          }
          const stored = getStoredClientFirebaseConfig();
          if (stored && isValidFirebaseClientConfig(stored)) {
            const ok = reinitializeFirebaseFromConfig(stored);
            if (ok && isFirestoreActive()) {
              void ensureAuthReady();
              void testConnection();
            }
            return ok;
          }
          return false;
        }
      }
      return false;
    } finally {
      serverConfigLoadPromise = null;
    }
  })();
  return serverConfigLoadPromise;
}

// Startup connectivity verification per Firestore SDK validation pattern
export async function testConnection(): Promise<void> {
  if (typeof window === 'undefined' || !isFirestoreActive() || !db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined' && !isVitestRuntime) {
  void initializeFirebaseFromServer();
}

export async function ensureAuthReady(): Promise<any> {
  if (!auth && typeof window !== 'undefined' && !isVitestRuntime) {
    await initializeFirebaseFromServer();
  }
  if (!auth) return null;
  if (auth.currentUser) return auth.currentUser;
  if (!authInitPromise) {
    authInitPromise = signInAnonymously(auth)
      .then((cred) => cred.user)
      .catch((err) => {
        authInitPromise = null;
        if (process.env.NODE_ENV !== 'production') {
          console.debug('[Firebase Auth] Anonymous sign-in notice:', err);
        }
        return null;
      });
  }
  return authInitPromise;
}

export const TERMINAL_SESSIONS_COLLECTION = 'terminalSessions';

let terminalSessionSyncPromise: Promise<boolean> | null = null;
let terminalSessionSynced = false;

async function callFirestoreServerEndpoint<T = any>(
  endpoint: string,
  payload: Record<string, any>,
  timeoutMs = 12000
): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return {
      ok: false,
      status: 400,
      error: `[Single DB Protocol] Firestore communication blocked. Active database authority is strictly ${getActiveDatabaseProvider().toUpperCase()}.`,
    };
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  const token = getMySqlSessionToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        ...payload,
        config: { activeProvider: 'firestore' },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const parsed = await res.json().catch(() => ({}));
    if (res.ok && parsed?.success) {
      return { ok: true, status: res.status, data: parsed as T };
    }
    return {
      ok: false,
      status: res.status,
      error: parsed?.error || `Server rejected request (${res.status}).`,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 503,
      error: err?.message || 'Firestore backend endpoint unreachable.',
    };
  }
}

/**
 * Sends a dual-backend `/api/erp/*` request strictly to the single active authoritative
 * provider (`firestore` or `mysql`). Never performs cross-database fallback.
 */
async function callAuthoritativeErpApi<T = any>(
  endpoint: string,
  payload: Record<string, any>,
  timeoutMs = 15000
): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
  const activeProvider = getActiveDatabaseProvider();
  if (activeProvider !== 'firestore' && activeProvider !== 'mysql') {
    return {
      ok: false,
      status: 503,
      error: `Active database authority "${activeProvider}" is unsupported for ${endpoint}. Configure Firestore or MySQL.`,
    };
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  const token = getMySqlSessionToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        ...payload,
        config: { activeProvider },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const parsed = await res.json().catch(() => ({}));
    if (res.ok && parsed?.success) {
      return { ok: true, status: res.status, data: parsed as T };
    }
    return {
      ok: false,
      status: res.status,
      error: parsed?.error || parsed?.message || `Server rejected request (${res.status}).`,
    };
  } catch (err: any) {
    const isTimeout =
      err?.name === 'TimeoutError' ||
      err?.name === 'AbortError' ||
      String(err?.message || '').toLowerCase().includes('timed out');
    return {
      ok: false,
      status: 503,
      error: isTimeout
        ? 'Request timed out waiting for the database server. Please retry.'
        : err?.message || 'Authoritative ERP backend endpoint unreachable.',
    };
  }
}

/**
 * Routes operational batch commits strictly to the active authoritative provider:
 * - Firestore -> /api/erp/operational/commit
 * - MySQL     -> /api/erp/mysql/operational/commit
 * Never performs cross-database fallback.
 */
async function callOperationalCommitEndpoint<T = any>(
  payload: Record<string, any>,
  timeoutMs = 15000
): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
  const activeProvider = getActiveDatabaseProvider();
  if (activeProvider === 'mysql') {
    return callAuthoritativeErpApi<T>('/api/erp/mysql/operational/commit', payload, timeoutMs);
  }
  if (activeProvider === 'firestore') {
    return callFirestoreServerEndpoint<T>('/api/erp/operational/commit', payload, timeoutMs);
  }
  return {
    ok: false,
    status: 503,
    error: `Active database authority "${activeProvider}" is unsupported for operational commit.`,
  };
}

async function fetchAllErpQueryPages<T = Record<string, any>>(
  endpoint: string,
  extractRows: (data: any) => T[],
  hasMoreFlag: (data: any) => boolean,
  pageSize = 200,
  maxPages = 50
): Promise<{ ok: boolean; rows: T[]; lastData?: any }> {
  const collected: T[] = [];
  let offset = 0;
  let lastData: any = null;
  for (let page = 0; page < maxPages; page += 1) {
    const res = await callAuthoritativeErpApi<any>(endpoint, {
      limit: pageSize,
      offset,
    });
    if (!res.ok || !res.data) {
      return { ok: false, rows: [] };
    }
    lastData = res.data;
    const rows = extractRows(res.data);
    collected.push(...rows);
    if (!hasMoreFlag(res.data) || rows.length === 0) {
      return { ok: true, rows: collected, lastData };
    }
    offset += pageSize;
  }
  return { ok: true, rows: collected, lastData };
}

export function waitForTerminalSessionReady(): Promise<boolean> {
  return terminalSessionSyncPromise || Promise.resolve(terminalSessionSynced);
}

/**
 * Synchronize the active terminal session via trusted backend `/api/auth/terminal-session`.
 * The server verifies the Firebase ID token and derives role/branch strictly from DB state.
 */
export function syncActiveTerminalSession(user: {
  id: string;
  username: string;
  role: string;
  assignedLocationId?: string;
}): Promise<boolean> {
  if (!isFirestoreActive() || !user?.id) return Promise.resolve(false);
  const run = async (): Promise<boolean> => {
    try {
      const firebaseUser = await ensureAuthReady();
      const firebaseIdToken =
        firebaseUser && typeof firebaseUser.getIdToken === 'function'
          ? await firebaseUser.getIdToken()
          : undefined;

      const res = await callFirestoreServerEndpoint<{ terminalSessionSynced?: boolean }>(
        '/api/auth/terminal-session',
        {
          staffId: user.id,
          username: user.username,
          firebaseIdToken,
        },
        6000
      );
      terminalSessionSynced = Boolean(res.ok && (res.data?.terminalSessionSynced ?? true));
      return res.ok;
    } catch (err) {
      terminalSessionSynced = false;
      console.debug('[Firestore] Terminal session registration notice:', err);
      return false;
    }
  };
  terminalSessionSyncPromise = run();
  return terminalSessionSyncPromise;
}

// Collection References
const FABRICS_COLLECTION = 'fabrics';
const STAFF_COLLECTION = 'staffUsers';
const SETTINGS_COLLECTION = 'storeSettings';
const SALES_COLLECTION = 'sales';
const SHIFTS_COLLECTION = 'posShifts';
const DISCREPANCY_ALERTS_COLLECTION = 'floatDiscrepancyAlerts';
const BRANCH_CHATS_COLLECTION = 'branchChats';
const CUSTOMER_CREDIT_ACCOUNTS_COLLECTION = 'customerCreditAccounts';
const CUSTOMER_CREDIT_TXS_COLLECTION = 'customerCreditTxs';
const BANK_ACCOUNTS_COLLECTION = 'bankAccounts';
const CASH_TRANSACTIONS_COLLECTION = 'cashTransactions';
const CUSTOMERS_COLLECTION = 'customers';
const SUPPLIERS_COLLECTION = 'suppliers';
const REMNANTS_COLLECTION = 'fabricRemnants';
const TAILORING_COLLECTION = 'tailoringOrders';
const CHEQUES_COLLECTION = 'cheques';
const HAND_EXCHANGES_COLLECTION = 'handExchanges';
const WHOLESALE_COLLECTION = 'wholesaleOrders';
const PURCHASE_ORDERS_COLLECTION = 'purchaseOrders';
const INWARD_PO_COLLECTION = 'inwardPurchaseOrders';
const GRN_COLLECTION = 'goodsReceivedNotes';
const STOCK_TRANSFERS_COLLECTION = 'stockTransfers';
const STOCK_TRANSFER_NOTES_COLLECTION = 'stockTransferNotes';
const RETURNS_COLLECTION = 'returns';
const DAY_CLOSING_COLLECTION = 'dayClosingReports';
const INTER_BRANCH_COLLECTION = 'interBranchSettlements';
const SUPPLIER_TXS_COLLECTION = 'supplierTransactions';
const ACTIVITY_LOGS_COLLECTION = 'activityLogs';
const STOREFRONT_SESSIONS_COLLECTION = 'storefrontSessions';
const RETURN_VOUCHERS_COLLECTION = 'returnVouchers';
const SYSTEM_ALERTS_COLLECTION = 'systemAlerts';
export const STAFF_CREDENTIALS_PRIVATE_COLLECTION = 'staffCredentialsPrivate';
export type { StaffPrivateCredentialRecord };

// Timeout helper for graceful offline fallback (12s default) with Single-DB Isolation Guard
function withTimeout<T>(promise: Promise<T>, timeoutMs = 12000): Promise<T> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return Promise.reject(
      new Error(
        `[Single DB Protocol] Firestore communication blocked. Active database authority is strictly ${getActiveDatabaseProvider().toUpperCase()}.`
      )
    );
  }
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Firestore connection timeout')), timeoutMs)
    ),
  ]);
}

/**
 * Load least-privilege, role- and branch-projected fabrics from the server ERP API.
 * Direct client reads on /fabrics are locked in firestore.rules to prevent costPrice,
 * supplier, purchase ref, and cross-branch stock leakage.
 */
export async function fetchFabricsFromFirestore(): Promise<FabricItem[] | null> {
  try {
    const result = await fetchAllErpQueryPages<FabricItem>(
      '/api/erp/query/fabrics',
      (data) => (Array.isArray(data?.rows) ? data.rows : []),
      (data) => Boolean(data?.hasMore)
    );
    return result.ok ? result.rows : null;
  } catch (err) {
    console.warn('[ERP API] fetchFabrics notice:', err);
    return null;
  }
}

/**
 * Save or update a single fabric via server-authoritative `/api/erp/fabrics/save`
 */
export async function saveFabricToFirestore(
  fabric: FabricItem,
  options?: { profileOnly?: boolean }
): Promise<boolean> {
  if (!fabric?.id) return false;
  const res = await callAuthoritativeErpApi('/api/erp/fabrics/save', {
    fabric: sanitizeFirestorePayload(fabric),
    branchId: (fabric as any).locationId || '',
    profileOnly: Boolean(options?.profileOnly),
  });
  if (!res.ok) {
    console.warn('[ERP API] saveFabric rejected:', res.error);
  }
  return res.ok;
}

/**
 * Update authoritative fabric pricing/cost/tax/supplier fields via `/api/erp/fabrics/pricing`
 */
export async function saveFabricPricingToFirestore(
  fabricId: string,
  updates: Record<string, any>,
  reason: string,
  branchId = '',
  expectedPricingVersion?: number
): Promise<{ ok: boolean; error?: string; pricingVersion?: number }> {
  const res = await callAuthoritativeErpApi<{ pricingVersion?: number }>('/api/erp/fabrics/pricing', {
    fabricId,
    branchId,
    updates,
    reason,
    ...(expectedPricingVersion !== undefined ? { expectedPricingVersion } : {}),
    idempotencyKey: `fp_${fabricId}_${Date.now()}`,
  });
  return { ok: res.ok, error: res.error, pricingVersion: res.data?.pricingVersion };
}

/**
 * Delete a fabric via server-authoritative `/api/erp/fabrics/delete`
 */
export async function deleteFabricFromFirestore(id: string, branchId = ''): Promise<boolean> {
  if (!id) return false;
  const res = await callAuthoritativeErpApi('/api/erp/fabrics/delete', {
    fabricId: id,
    branchId,
  });
  if (!res.ok) {
    console.warn(`[ERP API] Failed to delete fabric ${id}:`, res.error);
  }
  return res.ok;
}

/**
 * Idempotent non-destructive backfill: initializes missing stock_balances rows
 * for existing fabrics with positive stockByLocation quantities on the active backend.
 */
export async function backfillOpeningStockBalances(): Promise<{
  success: boolean;
  initializedCount: number;
  skippedCount: number;
  error?: string;
}> {
  const res = await callAuthoritativeErpApi<{
    initializedCount?: number;
    skippedCount?: number;
  }>('/api/erp/inventory/backfill-opening', {}, 30000);
  if (!res.ok) {
    return {
      success: false,
      initializedCount: 0,
      skippedCount: 0,
      error: res.error || 'Failed to sync opening stock balances.',
    };
  }
  return {
    success: true,
    initializedCount: Number(res.data?.initializedCount || 0),
    skippedCount: Number(res.data?.skippedCount || 0),
  };
}

/**
 * Batch seed initial fabrics via server-authoritative `/api/erp/fabrics/save`
 */
export async function seedFabricsToFirestore(fabrics: FabricItem[]): Promise<boolean> {
  return bulkSaveFabricsToFirestore(fabrics);
}

/**
 * Fetch staff users via server-authoritative `/api/erp/query/staff`.
 * Returns StaffUser[] if authorized, null if forbidden/offline.
 */
export async function fetchStaffUsersFromFirestore(): Promise<StaffUser[] | null> {
  try {
    const result = await fetchAllErpQueryPages<StaffUser>(
      '/api/erp/query/staff',
      (data) => (Array.isArray(data?.rows) ? data.rows : []),
      (data) => Boolean(data?.hasMore)
    );
    return result.ok ? result.rows : null;
  } catch {
    return null;
  }
}

/**
 * Sanitizes staff records so cleartext passwords, PINs, hashes, and salts are NEVER stored on public staffUsers documents.
 */
export function sanitizeStaffForCloud(user: StaffUser): StaffUser {
  const {
    password: _password,
    pin: _pin,
    passwordHash: _passwordHash,
    pinHash: _pinHash,
    credentialSalt: _credentialSalt,
    ...publicFields
  } = user;
  return publicFields as StaffUser;
}

/**
 * Client access to staffCredentialsPrivate is strictly disabled (server-only verification).
 */
export async function fetchStaffPrivateCredentialsFromFirestore(): Promise<StaffPrivateCredentialRecord[] | null> {
  return null;
}

export async function fetchStaffPrivateCredentialByIdFromFirestore(
  _staffId: string
): Promise<StaffPrivateCredentialRecord | null> {
  return null;
}

export async function saveStaffPrivateCredentialToFirestore(
  _record: StaffPrivateCredentialRecord
): Promise<boolean> {
  console.warn('[Firestore Security] Client writes to staffCredentialsPrivate are disabled; use /api/auth/staff-upsert.');
  return false;
}

/**
 * Save or update a staff user via server `/api/erp/operational/commit` (zero credentials stored on profile)
 */
export async function saveStaffUserToFirestore(user: StaffUser): Promise<boolean> {
  if (!user?.id) return false;
  const cleanUser = sanitizeFirestorePayload(sanitizeStaffForCloud(user));
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: STAFF_COLLECTION,
        docId: user.id,
        data: cleanUser,
        merge: true,
      },
    ],
  });
  return res.ok;
}

/**
 * Update only the signed-in staff user's lastLogin timestamp via `/api/erp/operational/commit`
 */
export async function saveStaffLastLoginToFirestore(
  staffId: string,
  lastLogin: string
): Promise<boolean> {
  if (!staffId || !lastLogin) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: STAFF_COLLECTION,
        docId: staffId,
        data: { id: staffId, lastLogin },
        merge: true,
      },
    ],
  });
  return res.ok;
}

/**
 * Delete a staff user via server `/api/erp/operational/commit`
 */
export async function deleteStaffUserFromFirestore(id: string): Promise<boolean> {
  if (!id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'delete',
        collection: STAFF_COLLECTION,
        docId: id,
      },
    ],
  });
  return res.ok;
}

/**
 * Seed initial staff users via server `/api/db/firestore/push-migration`
 */
export async function seedStaffUsersToFirestore(users: StaffUser[]): Promise<boolean> {
  if (!users || users.length === 0) return true;
  const res = await callFirestoreServerEndpoint('/api/db/firestore/push-migration', {
    collections: {
      [STAFF_COLLECTION]: users.map((u) => ({
        id: u.id,
        data: sanitizeFirestorePayload(sanitizeStaffForCloud(u)),
      })),
    },
  });
  return res.ok;
}

/**
 * Helper to remove any undefined fields recursively for Firestore payload safety
 */
export function sanitizeFirestorePayload<T>(obj: T): T {
  try {
    return JSON.parse(
      JSON.stringify(obj, (_, v) => (v === undefined ? null : v))
    );
  } catch {
    return obj;
  }
}

export function decodeFirestoreRestValue(val: any): any {
  if (!val || typeof val !== 'object') return val;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('timestampValue' in val) return String(val.timestampValue);
  if ('referenceValue' in val) return String(val.referenceValue);
  if ('bytesValue' in val) return String(val.bytesValue);
  if ('arrayValue' in val) {
    const values = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return values.map(decodeFirestoreRestValue);
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreRestValue(v);
    }
    return out;
  }
  return val;
}

async function fetchPublicDocViaFirestoreRest<T>(collectionName: string, docId: string, timeoutMs = 10000): Promise<T | null> {
  if (typeof fetch !== 'function' || !activeFirebaseConfig?.projectId) return null;
  const rawDb = activeFirebaseConfig.firestoreDatabaseId;
  const dbName = rawDb && String(rawDb).trim() ? String(rawDb).trim() : '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(activeFirebaseConfig.projectId)}/databases/${encodeURIComponent(dbName)}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    if (!json || !json.fields || typeof json.fields !== 'object') return null;
    const decoded: Record<string, any> = {};
    for (const [k, v] of Object.entries(json.fields)) {
      decoded[k] = decodeFirestoreRestValue(v);
    }
    return decoded as T;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function mergeBrandingAssetsIntoSettings(
  settings: StoreSettings,
  brandingData?: Partial<StoreSettings> | null
): StoreSettings {
  if (!brandingData) return settings;
  if (brandingData.dashboardLogoUrl && !settings.dashboardLogoUrl) {
    settings.dashboardLogoUrl = brandingData.dashboardLogoUrl;
  }
  if (brandingData.printerLogoUrl && !settings.printerLogoUrl) {
    settings.printerLogoUrl = brandingData.printerLogoUrl;
  }
  if (brandingData.websiteLogoUrl && !settings.websiteLogoUrl) {
    settings.websiteLogoUrl = brandingData.websiteLogoUrl;
  }
  if (brandingData.faviconUrl && !settings.faviconUrl) {
    settings.faviconUrl = brandingData.faviconUrl;
  }
  return settings;
}

/**
 * Fetch store settings from Firestore DB with cache + REST fallback for large configs / slow proxies
 */
export async function fetchStoreSettingsFromFirestore(): Promise<StoreSettings | null> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return null;
  }

  // 1. Prefer role-projected server API settings for authenticated staff sessions
  try {
    const apiRes = await fetch('/api/erp/query/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      credentials: 'include',
      body: JSON.stringify({ config: { activeProvider: 'firestore' } }),
    });
    if (apiRes.ok) {
      const apiData = await apiRes.json();
      if (apiData?.success && apiData.settings && typeof apiData.settings === 'object') {
        return apiData.settings as StoreSettings;
      }
    }
  } catch {
    // Fall through to safe public storefront config
  }

  await ensureAuthReady();
  if (!db) return null;

  // 2. Direct Firestore fallback reads strictly public_config + branding_assets (never global_config)
  const publicRef = doc(db, SETTINGS_COLLECTION, 'public_config');
  try {
    const snap = await withTimeout(getDoc(publicRef), 12000);
    if (!snap.exists()) return null;
    const settings = snap.data() as StoreSettings;

    try {
      const brandingDocRef = doc(db, SETTINGS_COLLECTION, 'branding_assets');
      const brandingSnap = await withTimeout(getDoc(brandingDocRef), 6000);
      if (brandingSnap.exists()) {
        mergeBrandingAssetsIntoSettings(settings, brandingSnap.data() as Partial<StoreSettings>);
      }
    } catch {
      // Non-critical supplementary check
    }

    return settings;
  } catch (err: any) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const errCode = typeof err === 'object' && err !== null ? String(err.code || '') : '';
    const isPermDenied =
      errCode.includes('permission-denied') ||
      errMsg.toLowerCase().includes('permission') ||
      errMsg.toLowerCase().includes('insufficient');

    if (isPermDenied) {
      const errInfo: FirestoreErrorInfo = {
        error: errMsg,
        operationType: OperationType.GET,
        path: `${SETTINGS_COLLECTION}/public_config`,
        authInfo: {
          userId: auth?.currentUser?.uid || null,
          email: auth?.currentUser?.email || null,
          emailVerified: auth?.currentUser?.emailVerified ?? null,
          isAnonymous: auth?.currentUser?.isAnonymous ?? null,
          tenantId: auth?.currentUser?.tenantId || null,
          providerInfo:
            auth?.currentUser?.providerData?.map((provider) => ({
              providerId: provider.providerId,
              email: provider.email,
            })) || [],
        },
      };
      console.warn('[Firestore DB] storeSettings permission diagnostic:', JSON.stringify(errInfo));
      return null;
    }

    try {
      const cachedSnap = await getDocFromCache(publicRef);
      if (cachedSnap.exists()) {
        return cachedSnap.data() as StoreSettings;
      }
    } catch {
      // Cache miss
    }

    const restSettings = await fetchPublicDocViaFirestoreRest<StoreSettings>(
      SETTINGS_COLLECTION,
      'public_config',
      10000
    );
    if (restSettings && Object.keys(restSettings).length > 0) {
      const restBranding = await fetchPublicDocViaFirestoreRest<Partial<StoreSettings>>(
        SETTINGS_COLLECTION,
        'branding_assets',
        5000
      );
      return mergeBrandingAssetsIntoSettings(restSettings, restBranding);
    }

    console.info('[Firestore DB] Using local storeSettings cache (cloud fetch unavailable):', errMsg);
    return null;
  }
}

function stripOversizedStrings<T>(obj: T, maxLen = 15000): T {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj.map((item) => stripOversizedStrings(item, maxLen)) as any;
  }
  const result: any = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'string' && v.length > maxLen) {
      result[k] = '';
    } else if (typeof v === 'object' && v !== null) {
      result[k] = stripOversizedStrings(v, maxLen);
    } else {
      result[k] = v;
    }
  }
  return result;
}

/**
 * Scrub database passwords and dummy admin credentials from cloud storeSettings
 */
export function sanitizeSettingsForCloud(settings: StoreSettings): StoreSettings {
  const safe = { ...settings };
  if (safe.databaseConfig) {
    safe.databaseConfig = {
      ...safe.databaseConfig,
      password: '', // Scrubbed from cloud storage to prevent credential leaks
      connectionUri: safe.databaseConfig.connectionUri
        ? safe.databaseConfig.connectionUri.replace(/:([^:@]+)@/, ':***@')
        : '',
    };
  }
  if (safe.dummyAdminSettings) {
    safe.dummyAdminSettings = {
      ...safe.dummyAdminSettings,
      password: '',
      pin: '',
    };
  }
  if (safe.whatsAppSettings && typeof safe.whatsAppSettings === 'object') {
    const wa = { ...safe.whatsAppSettings } as Record<string, any>;
    delete wa.metaAccessToken;
    delete wa.twilioAuthToken;
    delete wa.customWebhookSecret;
    safe.whatsAppSettings = wa as StoreSettings['whatsAppSettings'];
  }
  return safe;
}

/**
 * Extracts strictly public storefront branding & display fields (never database/admin/PIN/internal settings).
 */
export function extractPublicStoreSettings(settings: StoreSettings): Record<string, any> {
  const s = settings as Record<string, any>;
  return {
    businessName: s.businessName || s.storeName || '',
    storeName: s.storeName || s.businessName || '',
    tagline: s.tagline || '',
    address: s.address || '',
    phone: s.phone || '',
    email: s.email || '',
    website: s.website || '',
    currency: s.currency || s.currencyCode || '',
    currencyCode: s.currencyCode || s.currency || '',
    currencySymbol: s.currencySymbol || '',
    taxLabel: s.taxLabel || '',
    taxInclusivePricing: Boolean(s.taxInclusivePricing),
    showLogoOnReceipt: Boolean(s.showLogoOnReceipt),
    branchPhoneContacts: Array.isArray(s.branchPhoneContacts) ? s.branchPhoneContacts : [],
    dashboardLogoUrl: s.dashboardLogoUrl || '',
    websiteLogoUrl: s.websiteLogoUrl || '',
    faviconUrl: s.faviconUrl || '',
    webTheme: s.webTheme || undefined,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Save store settings to Firestore DB with deep payload sanitization
 */
export async function saveStoreSettingsToFirestore(settings: StoreSettings): Promise<boolean> {
  // Strictly MySQL-only when MySQL is authoritative (never touch Firebase/Firestore SDK)
  if (isMySqlActive()) {
    const cleanForMysql = sanitizeSettingsForCloud(settings);
    const res = await callAuthoritativeErpApi<{ updatedAt?: string }>(
      '/api/erp/mysql/settings/save',
      { settings: cleanForMysql },
      15000
    );
    if (!res.ok) {
      console.warn('[MySQL ERP] Failed to save store settings:', res.error);
    }
    return res.ok;
  }

  // Ensure anonymous auth is active before writing to satisfy security rules
  await ensureAuthReady();
  if (!db) return false;

  try {
    const cleanSettings = sanitizeFirestorePayload(
      stripOversizedStrings(
        {
          ...sanitizeSettingsForCloud(settings),
          lastSavedToDbAt: new Date().toISOString(),
        },
        150000
      )
    );
    const docRef = doc(db, SETTINGS_COLLECTION, 'global_config');
    await withTimeout(setDoc(docRef, cleanSettings, { merge: true }), 10000);

    // Also maintain dedicated public storefront settings doc (no internal config or credentials)
    try {
      const publicDocRef = doc(db, SETTINGS_COLLECTION, 'public_config');
      await withTimeout(
        setDoc(publicDocRef, sanitizeFirestorePayload(extractPublicStoreSettings(settings)), { merge: true }),
        5000
      );
    } catch {}

    // Also persist dedicated branding assets document in Firestore DB (non-blocking)
    if (
      settings.dashboardLogoUrl !== undefined ||
      settings.printerLogoUrl !== undefined ||
      settings.websiteLogoUrl !== undefined ||
      settings.faviconUrl !== undefined
    ) {
      try {
        const brandingDocRef = doc(db, SETTINGS_COLLECTION, 'branding_assets');
        await withTimeout(
          setDoc(
            brandingDocRef,
            sanitizeFirestorePayload({
              dashboardLogoUrl: settings.dashboardLogoUrl || '',
              printerLogoUrl: settings.printerLogoUrl || '',
              websiteLogoUrl: settings.websiteLogoUrl || '',
              faviconUrl: settings.faviconUrl || '',
              updatedAt: new Date().toISOString(),
            }),
            { merge: true }
          ),
          5000
        );
      } catch (brandingErr) {
        console.warn('[Firestore DB] Secondary branding assets doc notice:', brandingErr);
      }
    }

    return true;
  } catch (err: any) {
    console.warn('[Firestore DB] Failed to save settings to DB:', err?.message || err);
    // Fallback MUST still run sanitizeSettingsForCloud() -> stripOversizedStrings() -> sanitizeFirestorePayload()
    try {
      const lightweightSettings = sanitizeFirestorePayload(
        stripOversizedStrings(
          {
            ...sanitizeSettingsForCloud(settings),
            lastSavedToDbAt: new Date().toISOString(),
          },
          12000
        )
      );
      const docRef = doc(db, SETTINGS_COLLECTION, 'global_config');
      await withTimeout(setDoc(docRef, lightweightSettings, { merge: true }), 15000);
      return true;
    } catch (fallbackErr: any) {
      console.warn('[Firestore DB] Lightweight settings fallback error:', fallbackErr?.message || fallbackErr);
      throw fallbackErr;
    }
  }
}

/**
 * Subscribe to real-time store settings updates from Firestore DB
 */
export function subscribeStoreSettingsFromFirestore(
  onUpdate: (settings: StoreSettings) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return () => {};
  }
  let disposed = false;
  let unsubscribeSnapshot: (() => void) | null = null;

  (async () => {
    try {
      await ensureAuthReady();
      if (disposed || !db) return;
      const docRef = doc(db, SETTINGS_COLLECTION, 'public_config');
      unsubscribeSnapshot = onSnapshot(
        docRef,
        (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data() as StoreSettings;
            onUpdate(data);
          }
        },
        (error) => {
          if (onError) onError(error);
          console.warn('[Firestore DB] Real-time settings listener notice:', error);
        }
      );
    } catch (err) {
      if (onError) onError(err);
      console.warn('[Firestore DB] Subscribe settings error:', err);
    }
  })();

  return () => {
    disposed = true;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
  };
}

/**
 * Ping Firestore DB to test connection health and latency
 */
export async function testFirestoreConnection(): Promise<{ success: boolean; latencyMs: number; error?: string }> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return {
      success: false,
      latencyMs: 0,
      error: `Firestore communication is deactivated. Active database authority is strictly set to ${getActiveDatabaseProvider().toUpperCase()}.`,
    };
  }

  // Attempt anonymous sign-in if not authenticated yet
  await ensureAuthReady();
  if (!db) {
    return {
      success: false,
      latencyMs: 0,
      error: 'Firebase configuration is not yet configured on the server. Upload or configure Firebase JSON in the Database Setup Wizard.',
    };
  }

  const start = Date.now();
  try {
    // Probe a lightweight document path in storeSettings to measure true server latency without downloading heavy logos
    const probeRef = doc(db, SETTINGS_COLLECTION, '_connection_probe');
    await withTimeout(getDocFromServer(probeRef), 10000);
    return { success: true, latencyMs: Date.now() - start };
  } catch (err: any) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    let friendlyError = rawMsg;
    if (rawMsg.toLowerCase().includes('permission') || rawMsg.toLowerCase().includes('insufficient')) {
      const projLabel = activeFirebaseConfig?.projectId || 'unconfigured';
      friendlyError = `Missing or insufficient permissions: Firestore rejected access because Security Rules on project "${projLabel}" are currently blocking reads/writes. Please deploy firestore.rules and enable Anonymous Authentication.`;
    }
    return {
      success: false,
      latencyMs: Date.now() - start,
      error: friendlyError,
    };
  }
}

/**
 * Save/update a sales invoice via server `/api/erp/operational/commit`
 */
export async function saveSaleToFirestore(sale: SaleTransaction): Promise<boolean> {
  if (!sale?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: SALES_COLLECTION,
        docId: sale.id,
        data: sanitizeFirestorePayload(sale),
        merge: true,
      },
    ],
  });
  return res.ok;
}

/**
 * Sales deletion from client is prohibited; invoices must be voided via /api/erp/sales/void
 */
export async function deleteSaleFromFirestore(_saleId: string): Promise<boolean> {
  console.warn('[Firestore Security] Direct sale deletion is prohibited; use /api/erp/sales/void.');
  return false;
}

/**
 * Load all sales invoices from Firestore DB
 */
export async function fetchSalesFromFirestore(): Promise<SaleTransaction[] | null> {
  try {
    const result = await fetchAllErpQueryPages<SaleTransaction>(
      '/api/erp/query/sales',
      (data) => (Array.isArray(data?.rows) ? data.rows : []),
      (data) => Boolean(data?.hasMore)
    );
    return result.ok ? result.rows : null;
  } catch (err) {
    console.warn('[ERP API] Failed to fetch sales:', err);
    return null;
  }
}

/**
 * Fetch all shifts from Firestore DB
 */
export async function fetchShiftsFromFirestore(): Promise<PosShift[] | null> {
  try {
    const colRef = collection(db, SHIFTS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as PosShift);
  } catch (err) {
    console.warn('[Firestore DB] Failed to fetch posShifts from DB:', err);
    return null;
  }
}

/**
 * Save or update a POS shift via `/api/erp/operational/commit`
 */
export async function saveShiftToFirestore(shift: PosShift): Promise<boolean> {
  if (!shift?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: SHIFTS_COLLECTION,
        docId: shift.id,
        data: sanitizeFirestorePayload(shift),
        merge: true,
      },
    ],
  });
  return res.ok;
}

/**
 * Subscribe to real-time shifts changes across multiple devices/terminals
 */
export function subscribeShiftsFromFirestore(
  onUpdate: (shifts: PosShift[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return () => {};
  }
  let disposed = false;
  let unsubscribeSnapshot: (() => void) | null = null;

  (async () => {
    try {
      await ensureAuthReady();
      await waitForTerminalSessionReady();
      if (disposed || !db) return;
      const colRef = collection(db, SHIFTS_COLLECTION);
      unsubscribeSnapshot = onSnapshot(
        colRef,
        (snapshot) => {
          const shifts = snapshot.docs.map((d) => d.data() as PosShift);
          onUpdate(shifts);
        },
        (error) => {
          if (onError) onError(error);
          console.warn('[Firestore DB] Real-time shifts listener notice:', error);
        }
      );
    } catch (err) {
      if (onError) onError(err);
      console.warn('[Firestore DB] Subscribe shifts error:', err);
    }
  })();

  return () => {
    disposed = true;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
  };
}

/**
 * Delete a POS shift from Firestore DB
 */
export async function deleteShiftFromFirestore(id: string): Promise<boolean> {
  if (!id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [{ op: 'delete', collection: SHIFTS_COLLECTION, docId: id }],
  });
  return res.ok;
}

/**
 * Purge/clear all POS shifts and float discrepancy alerts from Firestore DB
 */
export async function clearAllShiftsFromFirestore(): Promise<boolean> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return false;
  }
  try {
    const deleteColChunked = async (colName: string) => {
      const colRef = collection(db, colName);
      const snap = await withTimeout(getDocs(colRef), 6000);
      for (let i = 0; i < snap.docs.length; i += 450) {
        const chunk = snap.docs.slice(i, i + 450);
        const batch = writeBatch(db);
        chunk.forEach((d) => batch.delete(d.ref));
        await withTimeout(batch.commit(), 8000);
      }
    };
    await deleteColChunked(SHIFTS_COLLECTION);
    await deleteColChunked(DISCREPANCY_ALERTS_COLLECTION);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to clear all shifts from DB:', err);
    return false;
  }
}

/**
 * Fetch all float discrepancy alerts from Firestore DB
 */
export async function fetchFloatDiscrepancyAlertsFromFirestore(): Promise<FloatDiscrepancyAlert[] | null> {
  try {
    const colRef = collection(db, DISCREPANCY_ALERTS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as FloatDiscrepancyAlert);
  } catch (err) {
    console.warn('[Firestore DB] Failed to fetch float discrepancy alerts from DB:', err);
    return null;
  }
}

/**
 * Save a float discrepancy alert to Firestore DB
 */
export async function saveFloatDiscrepancyAlertToFirestore(alert: FloatDiscrepancyAlert): Promise<boolean> {
  if (isMySqlActive()) {
    const res = await callOperationalCommitEndpoint({
      operations: [{ op: 'set', collection: DISCREPANCY_ALERTS_COLLECTION, docId: alert.id, data: sanitizeFirestorePayload(alert), merge: true }],
    });
    return res.ok;
  }
  try {
    const cleanAlert = sanitizeFirestorePayload(alert);
    const docRef = doc(db, DISCREPANCY_ALERTS_COLLECTION, alert.id);
    await withTimeout(setDoc(docRef, cleanAlert, { merge: true }), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to save float discrepancy alert to DB:', err);
    return false;
  }
}

/**
 * Permanently delete a float discrepancy alert from Firestore DB (Super Admin)
 */
export async function deleteFloatDiscrepancyAlertFromFirestore(alertId: string): Promise<boolean> {
  if (isMySqlActive()) {
    const res = await callOperationalCommitEndpoint({
      operations: [{ op: 'delete', collection: DISCREPANCY_ALERTS_COLLECTION, docId: alertId }],
    });
    return res.ok;
  }
  try {
    const docRef = doc(db, DISCREPANCY_ALERTS_COLLECTION, alertId);
    await withTimeout(deleteDoc(docRef), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to delete float discrepancy alert from DB:', err);
    return false;
  }
}

/**
 * Subscribe to real-time float discrepancy alerts for Super Admin and Manager dashboards
 */
export function subscribeFloatDiscrepancyAlertsFromFirestore(
  onUpdate: (alerts: FloatDiscrepancyAlert[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return () => {};
  }
  let disposed = false;
  let unsubscribeSnapshot: (() => void) | null = null;

  (async () => {
    try {
      await ensureAuthReady();
      await waitForTerminalSessionReady();
      if (disposed || !db) return;
      const colRef = collection(db, DISCREPANCY_ALERTS_COLLECTION);
      unsubscribeSnapshot = onSnapshot(
        colRef,
        (snapshot) => {
          const alerts = snapshot.docs.map((d) => d.data() as FloatDiscrepancyAlert);
          onUpdate(alerts);
        },
        (error) => {
          if (onError) onError(error);
          console.warn('[Firestore DB] Real-time discrepancy alerts listener notice:', error);
        }
      );
    } catch (err) {
      if (onError) onError(err);
      console.warn('[Firestore DB] Subscribe discrepancy alerts error:', err);
    }
  })();

  return () => {
    disposed = true;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
  };
}

// ============================================================================
// UNIFIED SYSTEM ALERTS & RISK AUDIT DATABASE
// ============================================================================

let systemAlertsPermissionDeniedUntil = 0;
let hasLoggedSystemAlertsPermissionWarning = false;

export function isSystemAlertsPermissionBlocked(): boolean {
  return Date.now() < systemAlertsPermissionDeniedUntil;
}

export async function fetchSystemAlertsFromFirestore(forceRetry = false): Promise<SystemAlertRecord[] | null> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return null;
  }
  if (!forceRetry && Date.now() < systemAlertsPermissionDeniedUntil) {
    return null;
  }
  try {
    await ensureAuthReady();
    await waitForTerminalSessionReady();
    if (!db) return null;
    const colRef = collection(db, SYSTEM_ALERTS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 5000);
    systemAlertsPermissionDeniedUntil = 0;
    hasLoggedSystemAlertsPermissionWarning = false;
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as SystemAlertRecord);
  } catch (err) {
    logSystemAlertPermissionDiagnostic(err, OperationType.GET);
    return null;
  }
}

function stripUndefinedAndNullFields<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedAndNullFields(item)) as unknown as T;
  }
  if (obj !== null && typeof obj === 'object' && !(obj instanceof Date)) {
    const cleaned: Record<string, unknown> = {};
    Object.entries(obj as Record<string, unknown>).forEach(([key, val]) => {
      if (val !== undefined && val !== null) {
        cleaned[key] = stripUndefinedAndNullFields(val);
      }
    });
    return cleaned as T;
  }
  return obj;
}

export function sanitizeSystemAlertForFirestore(alert: SystemAlertRecord): SystemAlertRecord | null {
  if (!alert) return null;
  const safeId = String(alert.id || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  if (!safeId) return null;

  const validSourceTypes = new Set(['security', 'float_discrepancy', 'operational']);
  const sourceType = validSourceTypes.has(alert.sourceType) ? alert.sourceType : 'operational';

  const validSeverities = new Set(['critical', 'warning', 'upcoming', 'info']);
  const severity = validSeverities.has(alert.severity) ? alert.severity : 'warning';

  const validStatuses = new Set(['active', 'resolved', 'cleared']);
  const status = validStatuses.has(alert.status) ? alert.status : 'active';

  const category = String(alert.category || 'general_alert').trim().slice(0, 60) || 'general_alert';
  const title = String(alert.title || category || 'System Alert').trim().slice(0, 195) || 'System Alert';
  const summary = String(alert.summary ?? title).slice(0, 490);
  const locationId = String(alert.locationId || 'all').trim().slice(0, 48) || 'all';

  return stripUndefinedAndNullFields({
    ...alert,
    id: safeId,
    sourceType,
    category,
    severity,
    status,
    title,
    summary,
    locationId,
    daysDelta:
      typeof alert.daysDelta === 'number' && Number.isFinite(alert.daysDelta)
        ? alert.daysDelta
        : undefined,
    urgencyScore:
      typeof alert.urgencyScore === 'number' && Number.isFinite(alert.urgencyScore)
        ? alert.urgencyScore
        : undefined,
    details:
      alert.details !== undefined && alert.details !== null && String(alert.details).length > 0
        ? String(alert.details).slice(0, 1450)
        : undefined,
    resolutionNotes:
      alert.resolutionNotes !== undefined &&
      alert.resolutionNotes !== null &&
      String(alert.resolutionNotes).length > 0
        ? String(alert.resolutionNotes).slice(0, 590)
        : undefined,
  }) as SystemAlertRecord;
}

function logSystemAlertPermissionDiagnostic(err: unknown, operationType: OperationType, docId?: string) {
  const errMsg = err instanceof Error ? err.message : String(err);
  const errCode = typeof err === 'object' && err !== null ? String((err as any).code || '') : '';
  const isPerm =
    errCode.includes('permission-denied') ||
    errMsg.toLowerCase().includes('permission') ||
    errMsg.toLowerCase().includes('insufficient');

  if (isPerm) {
    systemAlertsPermissionDeniedUntil = Date.now() + 60_000;
    if (hasLoggedSystemAlertsPermissionWarning) return;
    hasLoggedSystemAlertsPermissionWarning = true;
  }

  const info: FirestoreErrorInfo = {
    error: errMsg,
    operationType,
    path: docId ? `${SYSTEM_ALERTS_COLLECTION}/${docId}` : SYSTEM_ALERTS_COLLECTION,
    authInfo: {
      userId: auth?.currentUser?.uid || null,
      email: auth?.currentUser?.email || null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId || null,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
  };
  const projLabel = activeFirebaseConfig?.projectId || 'unconfigured';
  console.warn(
    `[Firestore DB] systemAlerts ${operationType} ${isPerm ? '(cloud sync paused 60s — local DB active)' : 'notice'} [project=${projLabel}, terminalSessionSynced=${terminalSessionSynced}]:`,
    JSON.stringify({
      ...info,
      hint: !auth?.currentUser
        ? `Enable Anonymous Sign-in in Firebase Console (Authentication → Sign-in method) and publish firestore.rules for project "${projLabel}".`
        : `Copy & publish updated firestore.rules (including /systemAlerts/{alertId}) in Settings → Database & Migration → Copy Firestore Rules for project "${projLabel}".`,
    })
  );
}

export async function saveSystemAlertToFirestore(alert: SystemAlertRecord, forceRetry = false): Promise<boolean> {
  if (isMySqlActive()) {
    const cleanAlert = sanitizeSystemAlertForFirestore(alert);
    if (!cleanAlert) return false;
    const res = await callOperationalCommitEndpoint({
      operations: [{ op: 'set', collection: SYSTEM_ALERTS_COLLECTION, docId: cleanAlert.id, data: cleanAlert, merge: true }],
    });
    return res.ok;
  }
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return false;
  }
  if (!forceRetry && Date.now() < systemAlertsPermissionDeniedUntil) {
    return false;
  }
  const cleanAlert = sanitizeSystemAlertForFirestore(alert);
  if (!cleanAlert) return false;
  try {
    await ensureAuthReady();
    await waitForTerminalSessionReady();
    if (!db) return false;
    const docRef = doc(db, SYSTEM_ALERTS_COLLECTION, cleanAlert.id);
    await withTimeout(setDoc(docRef, cleanAlert, { merge: true }), 4000);
    systemAlertsPermissionDeniedUntil = 0;
    hasLoggedSystemAlertsPermissionWarning = false;
    return true;
  } catch (err) {
    logSystemAlertPermissionDiagnostic(err, OperationType.WRITE, cleanAlert.id);
    return false;
  }
}

export async function bulkSaveSystemAlertsToFirestore(
  alerts: SystemAlertRecord[],
  forceRetry = false
): Promise<number> {
  if (isMySqlActive()) {
    if (!alerts || alerts.length === 0) return 0;
    const cleanForMysql = alerts
      .map((a) => sanitizeSystemAlertForFirestore(a))
      .filter((a): a is SystemAlertRecord => Boolean(a));
    if (cleanForMysql.length === 0) return 0;
    let saved = 0;
    const chunkSize = 150;
    for (let i = 0; i < cleanForMysql.length; i += chunkSize) {
      const chunk = cleanForMysql.slice(i, i + chunkSize);
      const res = await callOperationalCommitEndpoint({
        operations: chunk.map((a) => ({
          op: 'set',
          collection: SYSTEM_ALERTS_COLLECTION,
          docId: a.id,
          data: a,
          merge: true,
        })),
      });
      if (res.ok) saved += chunk.length;
    }
    return saved;
  }
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return 0;
  }
  if (!alerts || alerts.length === 0) return 0;
  if (!forceRetry && Date.now() < systemAlertsPermissionDeniedUntil) {
    return 0;
  }

  const cleanAlerts = alerts
    .map((a) => sanitizeSystemAlertForFirestore(a))
    .filter((a): a is SystemAlertRecord => Boolean(a));
  if (cleanAlerts.length === 0) return 0;

  try {
    await ensureAuthReady();
    await waitForTerminalSessionReady();
    if (!db) return 0;
    let saved = 0;
    const chunkSize = 350;
    for (let i = 0; i < cleanAlerts.length; i += chunkSize) {
      const chunk = cleanAlerts.slice(i, i + chunkSize);
      try {
        const batch = writeBatch(db);
        chunk.forEach((cleanAlert) => {
          batch.set(doc(db, SYSTEM_ALERTS_COLLECTION, cleanAlert.id), cleanAlert, { merge: true });
        });
        await withTimeout(batch.commit(), 8000);
        saved += chunk.length;
      } catch (chunkErr: any) {
        const errCode = String(chunkErr?.code || '');
        logSystemAlertPermissionDiagnostic(chunkErr, OperationType.WRITE, chunk[0]?.id);
        // Attempt targeted per-doc writes in case one malformed/locked record poisoned the batch
        let consecutivePermDenied = 0;
        for (const cleanAlert of chunk) {
          try {
            await withTimeout(
              setDoc(doc(db, SYSTEM_ALERTS_COLLECTION, cleanAlert.id), cleanAlert, { merge: true }),
              3500
            );
            saved++;
            consecutivePermDenied = 0;
          } catch (singleErr: any) {
            const singleCode = String(singleErr?.code || errCode || '');
            const singleMsg = String(singleErr?.message || '');
            if (singleCode.includes('permission-denied') || singleMsg.toLowerCase().includes('permission')) {
              consecutivePermDenied++;
              // Abort immediately if Firestore rules/session reject consecutive writes
              if (consecutivePermDenied >= 2) {
                throw singleErr;
              }
            }
          }
        }
      }
    }
    if (saved > 0) {
      systemAlertsPermissionDeniedUntil = 0;
      hasLoggedSystemAlertsPermissionWarning = false;
    }
    return saved;
  } catch (err) {
    logSystemAlertPermissionDiagnostic(err, OperationType.WRITE, cleanAlerts[0]?.id);
    return 0;
  }
}

export async function deleteSystemAlertFromFirestore(alertId: string): Promise<boolean> {
  if (isMySqlActive()) {
    const res = await callOperationalCommitEndpoint({
      operations: [{ op: 'delete', collection: SYSTEM_ALERTS_COLLECTION, docId: alertId }],
    });
    return res.ok;
  }
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return false;
  }
  try {
    await ensureAuthReady();
    await waitForTerminalSessionReady();
    const docRef = doc(db, SYSTEM_ALERTS_COLLECTION, alertId);
    await withTimeout(deleteDoc(docRef), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to delete systemAlert from DB:', err);
    return false;
  }
}

export async function clearResolvedSystemAlertsFromFirestore(alertIds: string[]): Promise<number> {
  if (isMySqlActive()) {
    const cleanIds = (alertIds || []).filter((id): id is string => Boolean(id));
    if (cleanIds.length === 0) return 0;
    let deleted = 0;
    const chunkSize = 150;
    for (let i = 0; i < cleanIds.length; i += chunkSize) {
      const chunk = cleanIds.slice(i, i + chunkSize);
      const res = await callOperationalCommitEndpoint({
        operations: chunk.map((id) => ({
          op: 'delete',
          collection: SYSTEM_ALERTS_COLLECTION,
          docId: id,
        })),
      });
      if (res.ok) deleted += chunk.length;
    }
    return deleted;
  }
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return 0;
  }
  if (!alertIds || alertIds.length === 0) return 0;
  try {
    await ensureAuthReady();
    await waitForTerminalSessionReady();
    let deleted = 0;
    const chunkSize = 350;
    for (let i = 0; i < alertIds.length; i += chunkSize) {
      const chunk = alertIds.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      chunk.forEach((id) => {
        if (id) {
          batch.delete(doc(db, SYSTEM_ALERTS_COLLECTION, id));
          deleted++;
        }
      });
      await withTimeout(batch.commit(), 8000);
    }
    return deleted;
  } catch (err) {
    console.warn('[Firestore DB] Failed to purge resolved systemAlerts from DB:', err);
    return 0;
  }
}

export function subscribeSystemAlertsFromFirestore(
  onUpdate: (alerts: SystemAlertRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return () => {};
  }
  let disposed = false;
  let unsubscribeSnapshot: (() => void) | null = null;

  (async () => {
    try {
      await ensureAuthReady();
      await waitForTerminalSessionReady();
      if (disposed || !db) return;
      const colRef = collection(db, SYSTEM_ALERTS_COLLECTION);
      unsubscribeSnapshot = onSnapshot(
        colRef,
        (snapshot) => {
          const alerts = snapshot.docs.map((d) => d.data() as SystemAlertRecord);
          onUpdate(alerts);
        },
        (error) => {
          if (onError) onError(error);
          console.warn('[Firestore DB] Real-time systemAlerts listener notice:', error);
        }
      );
    } catch (err) {
      if (onError) onError(err);
      console.warn('[Firestore DB] Subscribe systemAlerts error:', err);
    }
  })();

  return () => {
    disposed = true;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
  };
}

/**
 * Fetch all website branch chats from Firestore DB
 */
export async function fetchBranchChatsFromFirestore(): Promise<BranchChatInquiry[] | null> {
  try {
    const colRef = collection(db, BRANCH_CHATS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs
      .map((d) => d.data() as BranchChatInquiry)
      .filter((c) => c.id !== 'chat_sample_1' && c.id !== 'chat_sample_2');
  } catch (err) {
    console.warn('[Firestore DB] Failed to fetch branchChats from DB:', err);
    return null;
  }
}

/**
 * Save or update a website branch chat session in Firestore DB
 */
export async function saveBranchChatToFirestore(chat: BranchChatInquiry): Promise<boolean> {
  // Prevent legacy mock sample chats from ever being written to cloud database
  if (chat.id === 'chat_sample_1' || chat.id === 'chat_sample_2') return true;
  if (isMySqlActive()) {
    const res = await callOperationalCommitEndpoint({
      operations: [{ op: 'set', collection: BRANCH_CHATS_COLLECTION, docId: chat.id, data: sanitizeFirestorePayload(chat), merge: true }],
    });
    return res.ok;
  }
  try {
    const cleanChat = sanitizeFirestorePayload(chat);
    const docRef = doc(db, BRANCH_CHATS_COLLECTION, chat.id);
    await withTimeout(setDoc(docRef, cleanChat, { merge: true }), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to save branchChat to DB:', err);
    return false;
  }
}

/**
 * Permanently delete a website branch chat session from Firestore DB
 */
export async function deleteBranchChatFromFirestore(chatId: string): Promise<boolean> {
  if (isMySqlActive()) {
    const res = await callOperationalCommitEndpoint({
      operations: [{ op: 'delete', collection: BRANCH_CHATS_COLLECTION, docId: chatId }],
    });
    return res.ok;
  }
  try {
    const docRef = doc(db, BRANCH_CHATS_COLLECTION, chatId);
    await withTimeout(deleteDoc(docRef), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to delete branchChat from DB:', err);
    return false;
  }
}

/**
 * Permanently delete ALL website branch chat sessions from Firestore DB
 */
export async function clearAllBranchChatsFromFirestore(): Promise<boolean> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return false;
  }
  try {
    const colRef = collection(db, BRANCH_CHATS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    const deletePromises = snap.docs.map((d) => deleteDoc(d.ref));
    await Promise.all(deletePromises);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to clear all branchChats from DB:', err);
    return false;
  }
}

/**
 * Real-time listener for website customer inquiries across all devices & counters
 */
export function subscribeBranchChatsFromFirestore(
  onUpdate: (chats: BranchChatInquiry[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return () => {};
  }
  let disposed = false;
  let unsubscribeSnapshot: (() => void) | null = null;

  (async () => {
    try {
      await ensureAuthReady();
      if (disposed || !db) return;
      const colRef = collection(db, BRANCH_CHATS_COLLECTION);
      unsubscribeSnapshot = onSnapshot(
        colRef,
        (snapshot) => {
          const chats = snapshot.docs
            .map((d) => d.data() as BranchChatInquiry)
            .filter((c) => c.id !== 'chat_sample_1' && c.id !== 'chat_sample_2');
          onUpdate(chats);
        },
        (error) => {
          if (onError) onError(error);
          console.warn('[Firestore DB] Real-time branchChats listener notice:', error);
        }
      );
    } catch (err) {
      if (onError) onError(err);
      console.warn('[Firestore DB] Subscribe branchChats error:', err);
    }
  })();

  return () => {
    disposed = true;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
  };
}

// ============================================================================
// WEBSITE STOREFRONT VISITOR & ACTIVITY TELEMETRY
// ============================================================================

let storefrontReadPermissionDeniedUntil = 0;
let hasLoggedStorefrontReadWarning = false;

function logStorefrontReadDiagnostic(operationType: 'get' | 'list', err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  const isPermissionError =
    msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient');
  if (!isPermissionError) {
    console.warn(`[Firestore DB] storefrontSessions ${operationType} notice:`, err);
    return;
  }
  storefrontReadPermissionDeniedUntil = Date.now() + 60_000;
  if (hasLoggedStorefrontReadWarning) return;
  hasLoggedStorefrontReadWarning = true;
  const projLabel = activeFirebaseConfig?.projectId || 'unconfigured';
  console.warn('[Firestore DB] Real-time storefrontSessions read paused (using local analytics):', {
    error: msg,
    projectId: projLabel,
    path: STOREFRONT_SESSIONS_COLLECTION,
    operationType,
    authUid: auth?.currentUser?.uid || null,
    isAnonymous: auth?.currentUser?.isAnonymous ?? null,
    terminalSessionSynced,
    hint: !auth?.currentUser
      ? `Enable Anonymous Sign-in in Firebase Console (Authentication → Sign-in method) and publish firestore.rules for project "${projLabel}".`
      : `Publish firestore.rules (including /storefrontSessions/{sessionId}) in Firebase Console for project "${projLabel}".`,
  });
}

/**
 * Fetch all website storefront visitor sessions from Firestore DB (Staff only)
 */
export async function fetchStorefrontSessionsFromFirestore(): Promise<StorefrontVisitorSession[] | null> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return null;
  }
  if (Date.now() < storefrontReadPermissionDeniedUntil) {
    return null;
  }
  try {
    const firebaseUser = await ensureAuthReady();
    await waitForTerminalSessionReady();
    if (!firebaseUser?.uid) {
      return null;
    }
    const colRef = collection(db, STOREFRONT_SESSIONS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    hasLoggedStorefrontReadWarning = false;
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as StorefrontVisitorSession);
  } catch (err) {
    logStorefrontReadDiagnostic('get', err);
    return null;
  }
}

let storefrontSyncPermissionDeniedUntil = 0;
let hasLoggedStorefrontPermissionWarning = false;

/**
 * Save or update a visitor storefront session in Firestore DB
 */
export async function saveStorefrontSessionToFirestore(session: StorefrontVisitorSession): Promise<boolean> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return false;
  }
  if (Date.now() < storefrontSyncPermissionDeniedUntil) {
    return false;
  }
  try {
    await ensureAuthReady();
    const cleanSession = sanitizeFirestorePayload(session);
    const docRef = doc(db, STOREFRONT_SESSIONS_COLLECTION, session.id);
    await withTimeout(setDoc(docRef, cleanSession, { merge: true }), 4000);
    hasLoggedStorefrontPermissionWarning = false;
    return true;
  } catch (err: any) {
    const msg = err instanceof Error ? err.message : String(err);
    const isPermissionError =
      msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient');
    if (isPermissionError) {
      storefrontSyncPermissionDeniedUntil = Date.now() + 60_000;
      if (!hasLoggedStorefrontPermissionWarning) {
        hasLoggedStorefrontPermissionWarning = true;
        const projLabel = activeFirebaseConfig?.projectId || 'unconfigured';
        console.warn('[Firestore DB] Failed to save storefrontSession to DB (paused cloud sync for 60s; local analytics active):', {
          error: msg,
          projectId: projLabel,
          path: `${STOREFRONT_SESSIONS_COLLECTION}/${session.id}`,
          operationType: 'write',
          authUid: auth?.currentUser?.uid || null,
          isAnonymous: auth?.currentUser?.isAnonymous ?? null,
          hint: `Publish the /storefrontSessions/{sessionId} rule from firestore.rules to Firebase Console (project "${projLabel}").`,
        });
      }
    } else {
      console.warn('[Firestore DB] Failed to save storefrontSession to DB:', err);
    }
    return false;
  }
}

/**
 * Real-time listener for storefront visitor sessions (Staff Dashboard)
 */
export function subscribeStorefrontSessionsFromFirestore(
  onUpdate: (sessions: StorefrontVisitorSession[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return () => {};
  }
  if (Date.now() < storefrontReadPermissionDeniedUntil) {
    return () => {};
  }

  let disposed = false;
  let unsubscribeSnapshot: (() => void) | null = null;

  (async () => {
    try {
      const firebaseUser = await ensureAuthReady();
      await waitForTerminalSessionReady();
      if (disposed || !db) return;

      if (!firebaseUser?.uid) {
        logStorefrontReadDiagnostic(
          'list',
          new Error('Missing or insufficient permissions (Firebase Anonymous Auth unavailable).')
        );
        return;
      }

      const colRef = collection(db, STOREFRONT_SESSIONS_COLLECTION);
      unsubscribeSnapshot = onSnapshot(
        colRef,
        (snapshot) => {
          hasLoggedStorefrontReadWarning = false;
          const list = snapshot.docs.map((d) => d.data() as StorefrontVisitorSession);
          onUpdate(list);
        },
        (error) => {
          if (onError) onError(error);
          logStorefrontReadDiagnostic('list', error);
        }
      );
    } catch (err) {
      if (onError) onError(err);
      logStorefrontReadDiagnostic('list', err);
    }
  })();

  return () => {
    disposed = true;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
  };
}

/**
 * Permanently clear all storefront visitor analytics sessions from Firestore DB
 */
export async function clearAllStorefrontSessionsFromFirestore(): Promise<boolean> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return false;
  }
  try {
    await ensureAuthReady();
    const colRef = collection(db, STOREFRONT_SESSIONS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return true;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await withTimeout(batch.commit(), 5000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to clear storefrontSessions:', err);
    return false;
  }
}

// ============================================================================
// CUSTOMER CREDIT ACCOUNTS & CREDIT TRANSACTIONS
// ============================================================================

/**
 * Fetch all customer credit accounts from Firestore DB
 */
export async function fetchCustomerCreditAccountsFromFirestore(): Promise<CustomerCreditAccount[] | null> {
  try {
    const result = await fetchAllErpQueryPages<CustomerCreditAccount>(
      '/api/erp/query/customers',
      (data) => (Array.isArray(data?.creditAccounts) ? data.creditAccounts : []),
      (data) => Boolean(data?.hasMore)
    );
    return result.ok ? result.rows : null;
  } catch (err) {
    console.warn('[ERP API] Failed to fetch customerCreditAccounts:', err);
    return null;
  }
}

/**
 * Update a customer's credit limit via server-authoritative `/api/erp/credit/limit`
 */
export async function updateCustomerCreditLimitToFirestore(
  customerId: string,
  creditLimit: number,
  options?: { creditPeriodDays?: number; isBlocked?: boolean; branchId?: string; reason?: string }
): Promise<{ ok: boolean; error?: string }> {
  const res = await callAuthoritativeErpApi('/api/erp/credit/limit', {
    customerId,
    creditLimit,
    ...(options?.creditPeriodDays !== undefined ? { creditPeriodDays: options.creditPeriodDays } : {}),
    ...(options?.isBlocked !== undefined ? { isBlocked: options.isBlocked } : {}),
    ...(options?.branchId ? { branchId: options.branchId } : {}),
    reason: options?.reason || 'Credit limit updated',
  });
  return { ok: res.ok, error: res.error };
}

/**
 * Save or update a customer credit account via `/api/erp/operational/commit`
 */
export async function saveCustomerCreditAccountToFirestore(account: CustomerCreditAccount): Promise<boolean> {
  if (!account?.customerId) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: CUSTOMER_CREDIT_ACCOUNTS_COLLECTION,
        docId: account.customerId,
        data: sanitizeFirestorePayload(account),
        merge: true,
      },
    ],
  });
  return res.ok;
}

/**
 * Fetch all customer credit transactions from Firestore DB
 */
export async function fetchCustomerCreditTxsFromFirestore(): Promise<CustomerCreditTransaction[] | null> {
  try {
    const colRef = collection(db, CUSTOMER_CREDIT_TXS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as CustomerCreditTransaction);
  } catch (err) {
    console.warn('[Firestore DB] Failed to fetch customerCreditTxs:', err);
    return null;
  }
}

/**
 * Save a customer credit transaction via `/api/erp/operational/commit`
 */
export async function saveCustomerCreditTxToFirestore(tx: CustomerCreditTransaction): Promise<boolean> {
  if (!tx?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: CUSTOMER_CREDIT_TXS_COLLECTION,
        docId: tx.id,
        data: sanitizeFirestorePayload(tx),
        merge: true,
      },
    ],
  });
  return res.ok;
}

// ============================================================================
// BANK ACCOUNTS & CASH MOVEMENTS
// ============================================================================

/**
 * Fetch all bank accounts from Firestore DB
 */
export async function fetchBankAccountsFromFirestore(): Promise<BankAccount[] | null> {
  try {
    const res = await callAuthoritativeErpApi<any>('/api/erp/query/cash-treasury', {
      limit: 200,
      offset: 0,
    });
    if (!res.ok || !Array.isArray(res.data?.bankAccounts)) return null;
    return res.data.bankAccounts as BankAccount[];
  } catch (err) {
    console.warn('[ERP API] Failed to fetch bankAccounts:', err);
    return null;
  }
}

/**
 * Save or update a bank account via `/api/erp/operational/commit`
 */
export async function saveBankAccountToFirestore(account: BankAccount): Promise<boolean> {
  if (!account?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: BANK_ACCOUNTS_COLLECTION,
        docId: account.id,
        data: sanitizeFirestorePayload(account),
        merge: true,
      },
    ],
  });
  return res.ok;
}

/**
 * Delete a bank account via `/api/erp/operational/commit`
 */
export async function deleteBankAccountFromFirestore(accountId: string): Promise<boolean> {
  if (!accountId) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [{ op: 'delete', collection: BANK_ACCOUNTS_COLLECTION, docId: accountId }],
  });
  return res.ok;
}

/**
 * Fetch cash transactions via server-authoritative `/api/erp/query/cash-treasury`
 */
export async function fetchCashTransactionsFromFirestore(): Promise<CashTransaction[] | null> {
  try {
    const result = await fetchAllErpQueryPages<CashTransaction>(
      '/api/erp/query/cash-treasury',
      (data) => (Array.isArray(data?.cashTransactions) ? data.cashTransactions : Array.isArray(data?.rows) ? data.rows : []),
      (data) => Boolean(data?.hasMore)
    );
    return result.ok ? result.rows : null;
  } catch (err) {
    console.warn('[ERP API] Failed to fetch cashTransactions:', err);
    return null;
  }
}

/**
 * Save a cash transaction via `/api/erp/operational/commit`
 */
export async function saveCashTransactionToFirestore(tx: CashTransaction): Promise<boolean> {
  if (!tx?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: CASH_TRANSACTIONS_COLLECTION,
        docId: tx.id,
        data: sanitizeFirestorePayload(tx),
        merge: true,
      },
    ],
  });
  return res.ok;
}

/**
 * Delete a cash transaction via `/api/erp/operational/commit` (Manager/Admin enforced on server)
 */
export async function deleteCashTransactionFromFirestore(txId: string): Promise<boolean> {
  if (!txId) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'delete',
        collection: CASH_TRANSACTIONS_COLLECTION,
        docId: txId,
      },
    ],
  });
  return res.ok;
}

/**
 * Clear all cash transactions via server-authoritative POST /api/erp/cash/clear
 * (Client NEVER reads/selects IDs to delete; server enforces RBAC, branch scope, shift reset, and audit log.)
 */
export async function clearAllCashTransactionsFromFirestore(
  branchId = '',
  idempotencyKey?: string
): Promise<boolean> {
  try {
    const key =
      (idempotencyKey || '').trim() ||
      `cash_clear_${typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`}`;
    const res = await callAuthoritativeErpApi('/api/erp/cash/clear', {
      branchId,
      idempotencyKey: key,
      reason: 'Operator cleared cash register',
    }, 30000);
    if (!res.ok) {
      console.warn('[ERP API] clearAllCashTransactions rejected:', res.error);
    }
    return res.ok;
  } catch (err) {
    console.warn('[ERP API] Failed to clear all cashTransactions:', err);
    return false;
  }
}

// ============================================================================
// CUSTOMERS & SUPPLIERS
// ============================================================================

/**
 * Fetch least-privilege, role- and branch-projected customers from the server ERP API.
 * Direct client reads on /customers are locked in firestore.rules to prevent PII
 * and cross-branch financial bypass.
 */
export async function fetchCustomersFromFirestore(): Promise<Customer[] | null> {
  try {
    const result = await fetchAllErpQueryPages<Customer>(
      '/api/erp/query/customers',
      (data) => (Array.isArray(data?.rows) ? data.rows : []),
      (data) => Boolean(data?.hasMore)
    );
    return result.ok ? result.rows : null;
  } catch (err) {
    console.warn('[ERP API] Failed to fetch customers:', err);
    return null;
  }
}

/**
 * Save or update a customer via server-authoritative `/api/erp/customers/save`
 */
export async function saveCustomerToFirestore(cust: Customer): Promise<boolean> {
  if (!cust?.id) return false;
  const res = await callAuthoritativeErpApi('/api/erp/customers/save', {
    customer: sanitizeFirestorePayload(cust),
    branchId: (cust as any).locationId || '',
  });
  if (!res.ok) {
    console.warn('[ERP API] Failed to save customer:', res.error);
  }
  return res.ok;
}

/**
 * Delete a customer via server-authoritative `/api/erp/customers/delete`
 */
export async function deleteCustomerFromFirestore(customerId: string): Promise<boolean> {
  if (!customerId) return false;
  const res = await callAuthoritativeErpApi('/api/erp/customers/delete', {
    customerId,
  });
  if (!res.ok) {
    console.warn('[ERP API] Failed to delete customer:', res.error);
  }
  return res.ok;
}

/**
 * Fetch all suppliers via paginated server-authoritative `/api/erp/query/suppliers`
 */
export async function fetchSuppliersFromFirestore(): Promise<Supplier[] | null> {
  try {
    const result = await fetchAllErpQueryPages<Supplier>(
      '/api/erp/query/suppliers',
      (data) => (Array.isArray(data?.suppliers) ? data.suppliers : []),
      (data) => Boolean(data?.suppliersHasMore)
    );
    return result.ok ? result.rows : null;
  } catch (err) {
    console.warn('[ERP API] Failed to fetch suppliers:', err);
    return null;
  }
}

/**
 * Sends a supplier mutation strictly to the active authoritative server provider
 * (`firestore` or `mysql`). Never performs cross-database fallback.
 */
async function callAuthoritativeSupplierEndpoint<T = any>(
  endpoint: string,
  payload: Record<string, any>,
  timeoutMs = 15000
): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
  const activeProvider = getActiveDatabaseProvider();
  if (activeProvider !== 'firestore' && activeProvider !== 'mysql') {
    return {
      ok: false,
      status: 503,
      error: 'No authoritative database is active. Configure Firestore or MySQL first.',
    };
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  const token = getMySqlSessionToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        ...payload,
        config: { activeProvider },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const parsed = await res.json().catch(() => ({}));
    if (res.ok && parsed?.success) {
      return { ok: true, status: res.status, data: parsed as T };
    }
    return {
      ok: false,
      status: res.status,
      error:
        parsed?.error ||
        parsed?.message ||
        `Server rejected supplier request (HTTP ${res.status}).`,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 503,
      error: err?.message || 'Authoritative server unreachable while saving supplier.',
    };
  }
}

/**
 * Save or update a supplier via server-authoritative `/api/erp/suppliers/save`
 * returning detailed success/error information for UI confirmation.
 */
export async function saveSupplierToServerDetailed(sup: Supplier): Promise<{
  ok: boolean;
  supplier?: Supplier;
  error?: string;
}> {
  if (!sup?.id) {
    return { ok: false, error: 'Supplier ID is missing.' };
  }
  const safeSup: Supplier = {
    ...sup,
    name: String(sup.name || 'Vendor').trim().slice(0, 150) || 'Vendor',
  };
  const res = await callAuthoritativeSupplierEndpoint<{ supplier?: Supplier }>(
    '/api/erp/suppliers/save',
    {
      supplier: sanitizeFirestorePayload(safeSup),
      branchId: (safeSup as any).locationId || '',
    }
  );
  if (!res.ok) {
    console.warn('[ERP API] Failed to save supplier:', res.error);
    return { ok: false, error: res.error || 'Failed to save supplier to database.' };
  }
  return { ok: true, supplier: res.data?.supplier || safeSup };
}

/**
 * Save or update a supplier via server-authoritative `/api/erp/suppliers/save`
 */
export async function saveSupplierToFirestore(sup: Supplier): Promise<boolean> {
  const res = await saveSupplierToServerDetailed(sup);
  return res.ok;
}

/**
 * Delete a supplier via server-authoritative `/api/erp/suppliers/delete`
 */
export async function deleteSupplierFromFirestore(supplierId: string): Promise<boolean> {
  if (!supplierId) return false;
  const res = await callAuthoritativeSupplierEndpoint('/api/erp/suppliers/delete', {
    supplierId,
  });
  if (!res.ok) {
    console.warn('[ERP API] Failed to delete supplier:', res.error);
  }
  return res.ok;
}

/**
 * Cascade-delete a supplier via server-authoritative `/api/erp/suppliers/delete`
 * so linked fabrics are unlinked atomically on the server without direct client /fabrics writes.
 */
export async function deleteSupplierCascadeFromFirestore(
  supplierId: string,
  supplierName?: string
): Promise<boolean> {
  if (!supplierId) return false;
  const res = await callAuthoritativeSupplierEndpoint('/api/erp/suppliers/delete', {
    supplierId,
    supplierName,
    cascade: true,
  });
  if (!res.ok) {
    console.warn(`[ERP API] Failed cascade supplier delete (${supplierId}):`, res.error);
  }
  return res.ok;
}

/**
 * Seed customers to Firestore DB on first initialization
 */
export async function seedCustomersToFirestore(custs: Customer[]): Promise<boolean> {
  try {
    for (const c of custs) {
      await saveCustomerToFirestore(c);
    }
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to seed customers:', err);
    return false;
  }
}

/**
 * Seed suppliers to Firestore DB on first initialization
 */
export async function seedSuppliersToFirestore(sups: Supplier[]): Promise<boolean> {
  try {
    for (const s of sups) {
      await saveSupplierToFirestore(s);
    }
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to seed suppliers:', err);
    return false;
  }
}

/**
 * Seed bank accounts to Firestore DB on first initialization
 */
export async function seedBankAccountsToFirestore(banks: BankAccount[]): Promise<boolean> {
  try {
    for (const b of banks) {
      await saveBankAccountToFirestore(b);
    }
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to seed bank accounts:', err);
    return false;
  }
}

// ============================================================================
// OPERATIONAL MODULES (REMNANTS, TAILORING, CHEQUES, TRANSFERS, INWARD, ETC.)
// ============================================================================

export async function fetchFabricRemnantsFromFirestore(): Promise<FabricRemnant[] | null> {
  try {
    const colRef = collection(db, REMNANTS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as FabricRemnant);
  } catch (err) {
    console.warn('[Firestore DB] fetchFabricRemnants error:', err);
    return null;
  }
}

export async function saveFabricRemnantToFirestore(remnant: FabricRemnant): Promise<boolean> {
  if (isMySqlActive()) {
    const res = await callOperationalCommitEndpoint({
      operations: [{ op: 'set', collection: REMNANTS_COLLECTION, docId: remnant.id, data: sanitizeFirestorePayload(remnant), merge: true }],
    });
    return res.ok;
  }
  try {
    const docRef = doc(db, REMNANTS_COLLECTION, remnant.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(remnant), { merge: true }), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveFabricRemnant error:', err);
    return false;
  }
}

export async function deleteFabricRemnantFromFirestore(id: string): Promise<boolean> {
  if (isMySqlActive()) {
    const res = await callOperationalCommitEndpoint({
      operations: [{ op: 'delete', collection: REMNANTS_COLLECTION, docId: id }],
    });
    return res.ok;
  }
  try {
    const docRef = doc(db, REMNANTS_COLLECTION, id);
    await withTimeout(deleteDoc(docRef), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] deleteFabricRemnant error:', err);
    return false;
  }
}

export async function fetchTailoringOrdersFromFirestore(): Promise<TailoringOrder[] | null> {
  try {
    const colRef = collection(db, TAILORING_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as TailoringOrder);
  } catch (err) {
    console.warn('[Firestore DB] fetchTailoringOrders error:', err);
    return null;
  }
}

export async function saveTailoringOrderToFirestore(order: TailoringOrder): Promise<boolean> {
  if (!order?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: TAILORING_COLLECTION,
        docId: order.id,
        data: sanitizeFirestorePayload(order),
        merge: true,
      },
    ],
  });
  return res.ok;
}

export async function deleteTailoringOrderFromFirestore(id: string): Promise<boolean> {
  if (!id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [{ op: 'delete', collection: TAILORING_COLLECTION, docId: id }],
  });
  return res.ok;
}

export async function fetchChequesFromFirestore(): Promise<ChequeRecord[] | null> {
  try {
    const colRef = collection(db, CHEQUES_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as ChequeRecord);
  } catch (err) {
    console.warn('[Firestore DB] fetchCheques error:', err);
    return null;
  }
}

export async function saveChequeToFirestore(cheque: ChequeRecord): Promise<boolean> {
  if (!cheque?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: CHEQUES_COLLECTION,
        docId: cheque.id,
        data: sanitizeFirestorePayload(cheque),
        merge: true,
      },
    ],
  });
  return res.ok;
}

export async function deleteChequeFromFirestore(id: string): Promise<boolean> {
  if (!id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'delete',
        collection: CHEQUES_COLLECTION,
        docId: id,
      },
    ],
  });
  return res.ok;
}

export async function fetchHandExchangesFromFirestore(): Promise<HandExchange[] | null> {
  try {
    const colRef = collection(db, HAND_EXCHANGES_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as HandExchange);
  } catch (err) {
    console.warn('[Firestore DB] fetchHandExchanges error:', err);
    return null;
  }
}

export async function saveHandExchangeToFirestore(exchange: HandExchange): Promise<boolean> {
  if (isMySqlActive()) {
    const res = await callOperationalCommitEndpoint({
      operations: [{ op: 'set', collection: HAND_EXCHANGES_COLLECTION, docId: exchange.id, data: sanitizeFirestorePayload(exchange), merge: true }],
    });
    return res.ok;
  }
  try {
    const docRef = doc(db, HAND_EXCHANGES_COLLECTION, exchange.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(exchange), { merge: true }), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveHandExchange error:', err);
    return false;
  }
}

export async function deleteHandExchangeFromFirestore(id: string): Promise<boolean> {
  if (isMySqlActive()) {
    const res = await callOperationalCommitEndpoint({
      operations: [{ op: 'delete', collection: HAND_EXCHANGES_COLLECTION, docId: id }],
    });
    return res.ok;
  }
  try {
    const docRef = doc(db, HAND_EXCHANGES_COLLECTION, id);
    await withTimeout(deleteDoc(docRef), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] deleteHandExchange error:', err);
    return false;
  }
}

export async function fetchWholesaleOrdersFromFirestore(): Promise<WholesaleOrder[] | null> {
  try {
    const colRef = collection(db, WHOLESALE_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as WholesaleOrder);
  } catch (err) {
    console.warn('[Firestore DB] fetchWholesaleOrders error:', err);
    return null;
  }
}

export async function saveWholesaleOrderToFirestore(order: WholesaleOrder): Promise<boolean> {
  const res = await callOperationalCommitEndpoint({
    operations: [{ op: 'set', collection: WHOLESALE_COLLECTION, docId: order.id, data: sanitizeFirestorePayload(order), merge: true }],
  });
  if (!res.ok) {
    console.warn('[Operational DB] saveWholesaleOrder error:', res.error);
  }
  return res.ok;
}

export async function deleteWholesaleOrderFromFirestore(orderId: string): Promise<{ ok: boolean; error?: string }> {
  const res = await callOperationalCommitEndpoint({
    operations: [{ op: 'delete', collection: WHOLESALE_COLLECTION, docId: orderId }],
  });
  if (!res.ok) {
    console.warn('[Operational DB] deleteWholesaleOrder error:', res.error);
    return { ok: false, error: res.error || 'Failed to delete wholesale order.' };
  }
  return { ok: true };
}

export async function fetchPurchaseOrdersFromFirestore(): Promise<PurchaseOrder[] | null> {
  try {
    const colRef = collection(db, PURCHASE_ORDERS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as PurchaseOrder);
  } catch (err) {
    console.warn('[Firestore DB] fetchPurchaseOrders error:', err);
    return null;
  }
}

export async function savePurchaseOrderToFirestore(order: PurchaseOrder): Promise<boolean> {
  const res = await callOperationalCommitEndpoint({
    operations: [{ op: 'set', collection: PURCHASE_ORDERS_COLLECTION, docId: order.id, data: sanitizeFirestorePayload(order), merge: true }],
  });
  if (!res.ok) {
    console.warn('[Operational DB] savePurchaseOrder error:', res.error);
  }
  return res.ok;
}

export async function deletePurchaseOrderFromFirestore(orderId: string): Promise<{ ok: boolean; error?: string }> {
  const res = await callOperationalCommitEndpoint({
    operations: [{ op: 'delete', collection: PURCHASE_ORDERS_COLLECTION, docId: orderId }],
  });
  if (!res.ok) {
    console.warn('[Operational DB] deletePurchaseOrder error:', res.error);
    return { ok: false, error: res.error || 'Failed to delete purchase order.' };
  }
  return { ok: true };
}

export async function fetchInwardPurchaseOrdersFromFirestore(): Promise<InwardPurchaseOrder[] | null> {
  try {
    const colRef = collection(db, INWARD_PO_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as InwardPurchaseOrder);
  } catch (err) {
    console.warn('[Firestore DB] fetchInwardPurchaseOrders error:', err);
    return null;
  }
}

export async function saveInwardPurchaseOrderToFirestore(order: InwardPurchaseOrder): Promise<boolean> {
  if (!order?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: INWARD_PO_COLLECTION,
        docId: order.id,
        data: sanitizeFirestorePayload(order),
        merge: true,
      },
    ],
  });
  return res.ok;
}

export async function fetchGoodsReceivedNotesFromFirestore(): Promise<GoodsReceivedNote[] | null> {
  try {
    const colRef = collection(db, GRN_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as GoodsReceivedNote);
  } catch (err) {
    console.warn('[Firestore DB] fetchGoodsReceivedNotes error:', err);
    return null;
  }
}

export async function saveGoodsReceivedNoteToFirestore(grn: GoodsReceivedNote): Promise<boolean> {
  if (!grn?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: GRN_COLLECTION,
        docId: grn.id,
        data: sanitizeFirestorePayload(grn),
        merge: true,
      },
    ],
  });
  return res.ok;
}

export async function fetchStockTransfersFromFirestore(): Promise<StockTransfer[] | null> {
  try {
    const colRef = collection(db, STOCK_TRANSFERS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as StockTransfer);
  } catch (err) {
    console.warn('[Firestore DB] fetchStockTransfers error:', err);
    return null;
  }
}

export async function saveStockTransferToFirestore(transfer: StockTransfer): Promise<boolean> {
  if (!transfer?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: STOCK_TRANSFERS_COLLECTION,
        docId: transfer.id,
        data: sanitizeFirestorePayload(transfer),
        merge: true,
      },
    ],
  });
  return res.ok;
}

export async function fetchStockTransferNotesFromFirestore(): Promise<StockTransferNote[] | null> {
  try {
    const colRef = collection(db, STOCK_TRANSFER_NOTES_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as StockTransferNote);
  } catch (err) {
    console.warn('[Firestore DB] fetchStockTransferNotes error:', err);
    return null;
  }
}

export async function saveStockTransferNoteToFirestore(note: StockTransferNote): Promise<boolean> {
  if (!note?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: STOCK_TRANSFER_NOTES_COLLECTION,
        docId: note.id,
        data: sanitizeFirestorePayload(note),
        merge: true,
      },
    ],
  });
  return res.ok;
}

export async function fetchReturnsFromFirestore(): Promise<ReturnExchangeRecord[] | null> {
  try {
    const colRef = collection(db, RETURNS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as ReturnExchangeRecord);
  } catch (err) {
    console.warn('[Firestore DB] fetchReturns error:', err);
    return null;
  }
}

export async function saveReturnToFirestore(returnRec: ReturnExchangeRecord): Promise<boolean> {
  if (!returnRec?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: RETURNS_COLLECTION,
        docId: returnRec.id,
        data: sanitizeFirestorePayload(returnRec),
        merge: true,
      },
    ],
  });
  return res.ok;
}

export async function fetchReturnVouchersFromFirestore(): Promise<ReturnVoucher[] | null> {
  try {
    await ensureAuthReady();
    const colRef = collection(db, RETURN_VOUCHERS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 6000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as ReturnVoucher);
  } catch (err) {
    console.warn('[Firestore DB] fetchReturnVouchers error:', err);
    return null;
  }
}

export async function saveReturnVoucherToFirestore(voucher: ReturnVoucher): Promise<boolean> {
  if (!voucher?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: RETURN_VOUCHERS_COLLECTION,
        docId: voucher.id,
        data: sanitizeFirestorePayload(voucher),
        merge: true,
      },
    ],
  });
  return res.ok;
}

export async function deleteReturnVoucherFromFirestore(voucherId: string): Promise<boolean> {
  if (!voucherId) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'delete',
        collection: RETURN_VOUCHERS_COLLECTION,
        docId: voucherId,
      },
    ],
  });
  return res.ok;
}

export function subscribeReturnVouchersFromFirestore(
  onUpdate: (vouchers: ReturnVoucher[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return () => {};
  }
  let disposed = false;
  let unsubscribeSnapshot: (() => void) | null = null;

  (async () => {
    try {
      await ensureAuthReady();
      await waitForTerminalSessionReady();
      if (disposed || !db) return;
      const colRef = collection(db, RETURN_VOUCHERS_COLLECTION);
      unsubscribeSnapshot = onSnapshot(
        colRef,
        (snapshot) => {
          const list = snapshot.docs.map((d) => d.data() as ReturnVoucher);
          onUpdate(list);
        },
        (error) => {
          if (onError) onError(error);
          console.warn('[Firestore DB] Real-time returnVouchers listener notice:', error);
        }
      );
    } catch (err) {
      if (onError) onError(err);
      console.warn('[Firestore DB] Subscribe returnVouchers error:', err);
    }
  })();

  return () => {
    disposed = true;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
  };
}

export async function fetchDayClosingReportsFromFirestore(): Promise<DayClosingZReport[] | null> {
  try {
    const colRef = collection(db, DAY_CLOSING_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as DayClosingZReport);
  } catch (err) {
    console.warn('[Firestore DB] fetchDayClosingReports error:', err);
    return null;
  }
}

export async function saveDayClosingReportToFirestore(report: DayClosingZReport): Promise<boolean> {
  if (!report?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: DAY_CLOSING_COLLECTION,
        docId: report.id,
        data: sanitizeFirestorePayload(report),
        merge: true,
      },
    ],
  });
  return res.ok;
}

export async function fetchInterBranchSettlementsFromFirestore(): Promise<InterBranchSettlementEntry[] | null> {
  try {
    const colRef = collection(db, INTER_BRANCH_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as InterBranchSettlementEntry);
  } catch (err) {
    console.warn('[Firestore DB] fetchInterBranchSettlements error:', err);
    return null;
  }
}

export async function saveInterBranchSettlementToFirestore(entry: InterBranchSettlementEntry): Promise<boolean> {
  if (!entry?.id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: INTER_BRANCH_COLLECTION,
        docId: entry.id,
        data: sanitizeFirestorePayload(entry),
        merge: true,
      },
    ],
  });
  return res.ok;
}

export async function fetchSupplierTransactionsFromFirestore(): Promise<SupplierTransaction[] | null> {
  try {
    const res = await callAuthoritativeErpApi<any>('/api/erp/query/suppliers', {
      limit: 200,
      offset: 0,
    });
    if (!res.ok || !Array.isArray(res.data?.supplierTransactions)) return null;
    return res.data.supplierTransactions as SupplierTransaction[];
  } catch (err) {
    console.warn('[ERP API] fetchSupplierTransactions error:', err);
    return null;
  }
}

export async function saveSupplierTransactionToFirestore(tx: SupplierTransaction): Promise<boolean> {
  if (!tx?.id) return false;
  const amt = Number(tx.amount);
  const cleanTx: SupplierTransaction = {
    ...tx,
    supplierId: String(tx.supplierId || 'unknown').trim().slice(0, 128) || 'unknown',
    amount: Number.isFinite(amt) && amt >= 0 ? Math.min(100000000, amt) : 0,
  };
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'set',
        collection: SUPPLIER_TXS_COLLECTION,
        docId: tx.id,
        data: sanitizeFirestorePayload(cleanTx),
        merge: true,
      },
    ],
  });
  return res.ok;
}

export async function bulkSaveSupplierTransactionsToFirestore(txsList: SupplierTransaction[]): Promise<boolean> {
  if (!txsList || txsList.length === 0) return true;
  const ops = txsList
    .filter((tx) => tx?.id)
    .map((tx) => {
      const amt = Number(tx.amount);
      const cleanTx: SupplierTransaction = {
        ...tx,
        supplierId: String(tx.supplierId || 'unknown').trim().slice(0, 128) || 'unknown',
        amount: Number.isFinite(amt) && amt >= 0 ? Math.min(100000000, amt) : 0,
      };
      return {
        op: 'set' as const,
        collection: SUPPLIER_TXS_COLLECTION,
        docId: tx.id,
        data: sanitizeFirestorePayload(cleanTx),
        merge: true,
      };
    });
  for (let i = 0; i < ops.length; i += 150) {
    const res = await callOperationalCommitEndpoint({
      operations: ops.slice(i, i + 150),
    }, 15000);
    if (!res.ok) return false;
  }
  return true;
}

export async function deleteSupplierTransactionFromFirestore(id: string): Promise<boolean> {
  if (!id) return false;
  const res = await callOperationalCommitEndpoint({
    operations: [
      {
        op: 'delete',
        collection: SUPPLIER_TXS_COLLECTION,
        docId: id,
      },
    ],
  });
  return res.ok;
}

/**
 * Clear all supplier transactions via server-authoritative POST /api/erp/suppliers/clear-transactions
 * (Client NEVER reads/selects IDs to delete; server enforces RBAC, branch scope, AP reset, and audit log.)
 */
export async function clearAllSupplierTransactionsFromFirestore(
  branchId = '',
  idempotencyKey?: string
): Promise<boolean> {
  try {
    const key =
      (idempotencyKey || '').trim() ||
      `sup_clear_${typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`}`;
    const res = await callAuthoritativeErpApi('/api/erp/suppliers/clear-transactions', {
      branchId,
      idempotencyKey: key,
      reason: 'Operator cleared supplier ledger',
    }, 30000);
    if (!res.ok) {
      console.warn('[ERP API] clearAllSupplierTransactions rejected:', res.error);
    }
    return res.ok;
  } catch (err) {
    console.warn('[ERP API] clearAllSupplierTransactions error:', err);
    return false;
  }
}

export async function fetchActivityLogsFromFirestore(): Promise<ActivityLog[] | null> {
  try {
    const colRef = collection(db, ACTIVITY_LOGS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 5000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as ActivityLog);
  } catch (err) {
    console.warn('[Firestore DB] fetchActivityLogs error:', err);
    return null;
  }
}

export async function saveActivityLogToFirestore(log: ActivityLog): Promise<boolean> {
  if (!log?.id) return false;
  try {
    const res = isMySqlActive()
      ? await callAuthoritativeErpApi('/api/erp/mysql/activity-logs/save', { log: sanitizeFirestorePayload(log) }, 5000)
      : await callFirestoreServerEndpoint('/api/erp/activity-logs/save', { log: sanitizeFirestorePayload(log) }, 5000);
    if (!res.ok) {
      if (res.status !== 401) {
        console.warn('[ERP DB] saveActivityLog rejected:', res.error);
      }
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[ERP DB] saveActivityLog error:', err);
    return false;
  }
}

export async function deleteActivityLogFromFirestore(id: string): Promise<boolean> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return false;
  }
  try {
    const docRef = doc(db, ACTIVITY_LOGS_COLLECTION, id);
    await withTimeout(deleteDoc(docRef), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] deleteActivityLog error:', err);
    return false;
  }
}

export async function clearAllActivityLogsFromFirestore(): Promise<boolean> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return false;
  }
  try {
    await ensureAuthReady();
    const colRef = collection(db, ACTIVITY_LOGS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 8000);
    if (!snap.empty) {
      for (let i = 0; i < snap.docs.length; i += 400) {
        const chunk = snap.docs.slice(i, i + 400);
        const batch = writeBatch(db);
        chunk.forEach((d) => batch.delete(d.ref));
        await withTimeout(batch.commit(), 15000);
      }
    }
    return true;
  } catch (err) {
    console.warn('[Firestore DB] clearAllActivityLogs error:', err);
    return false;
  }
}

export function sanitizeFabricForFirestoreRule(f: FabricItem): FabricItem {
  const safeName = (String(f.name || '').trim() || 'Unnamed Fabric Item').slice(0, 200);
  const rawRetail = Number(f.retailPrice);
  const safeRetail = Number.isFinite(rawRetail) && rawRetail >= 0 ? Math.min(rawRetail, 100000000) : 0;
  const rawCost = Number(f.costPrice);
  const safeCost = Number.isFinite(rawCost) && rawCost >= 0 ? Math.min(rawCost, 100000000) : 0;
  const rawWs = Number(f.wholesalePrice);
  const safeWs = Number.isFinite(rawWs) && rawWs >= 0 ? Math.min(rawWs, 100000000) : 0;
  return {
    ...f,
    name: safeName,
    retailPrice: safeRetail,
    costPrice: safeCost,
    wholesalePrice: safeWs,
  };
}

export async function bulkSaveFabricsToFirestore(
  fabricsList: FabricItem[],
  options?: { profileOnly?: boolean }
): Promise<boolean> {
  if (!fabricsList || fabricsList.length === 0) return true;
  const activeProvider = getActiveDatabaseProvider();
  if (activeProvider !== 'firestore' && activeProvider !== 'mysql') {
    return false;
  }
  const validList = fabricsList.filter((f) => f && f.id).map((f) => sanitizeFirestorePayload(sanitizeFabricForFirestoreRule(f)));
  const CHUNK_SIZE = 80;
  let allOk = true;
  for (let i = 0; i < validList.length; i += CHUNK_SIZE) {
    const chunk = validList.slice(i, i + CHUNK_SIZE);
    const res = await callAuthoritativeErpApi('/api/erp/fabrics/save', {
      fabrics: chunk,
      profileOnly: Boolean(options?.profileOnly),
    }, 25000);
    if (!res.ok) {
      console.warn('[ERP API] bulkSaveFabrics chunk rejected:', res.error);
      allOk = false;
    }
  }
  return allOk;
}

// ============================================================================
// ATOMIC MULTI-DOCUMENT FINANCIAL TRANSACTIONS
// ============================================================================

export interface AtomicCreditSettlementPayload {
  customerId: string;
  amount: number;
  paymentMode: 'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque';
  receiptNumber: string;
  notes?: string;
  handledBy: string;
  destinationType?: 'cash_drawer' | 'bank_account';
  bankAccountId?: string;
  shiftId?: string;
  locationId?: string;
  fromDetails?: string;
  toDetails?: string;
  creditTxId?: string;
  cashTxId?: string;
}

export interface AtomicCreditSettlementResult {
  success: boolean;
  error?: string;
  remainingBalance?: number;
  creditTx?: CustomerCreditTransaction;
  cashTx?: CashTransaction;
}

/**
 * Atomically records a customer credit payment across all impacted ledgers:
 * 1. CustomerCreditAccount (subtraction of outstanding balance & increase of total payments)
 * 2. Customer record (outstandingBalance update)
 * 3. CustomerCreditTransaction (audit receipt record)
 * 4. Active POS Shift (inflow to drawer if cash_drawer)
 * 5. BankAccount (inflow to bank if bank_account)
 * 6. CashTransaction (synchronized accounting cash/bank entry)
 * All executed inside a strict Firestore runTransaction() to prevent race conditions & out-of-sync drawers.
 */
/**
 * Routes customer credit settlement through the server-authoritative atomic endpoint `/api/erp/credit/payment`.
 */
export async function executeAtomicCreditSettlement(
  payload: AtomicCreditSettlementPayload
): Promise<AtomicCreditSettlementResult> {
  const txId = payload.creditTxId || `cctx_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const res = await callAuthoritativeErpApi<{
    creditTx?: CustomerCreditTransaction;
    cashTx?: CashTransaction;
    remainingBalance?: number;
  }>('/api/erp/credit/payment', {
    txId,
    customerId: payload.customerId,
    locationId: payload.locationId || 'loc_main',
    amount: payload.amount,
    paymentMode: payload.paymentMode,
    referenceNumber: payload.receiptNumber,
    notes: payload.notes,
    bankAccountId: payload.bankAccountId,
    idempotencyKey: `ar_pay_${txId}`,
  });

  if (!res.ok) {
    return { success: false, error: res.error || 'Credit settlement failed.' };
  }
  return {
    success: true,
    remainingBalance: res.data?.remainingBalance,
    creditTx: res.data?.creditTx,
    cashTx: res.data?.cashTx,
  };
}

/**
 * Atomically increments shift drawer balance using Firestore transaction
 */
export async function atomicIncrementShiftDrawer(_shiftId: string, _cashDelta: number): Promise<boolean> {
  console.warn('[Security] Direct client shift drawer mutation is disabled; use server-authoritative ERP transaction endpoints.');
  return false;
}

/**
 * Permanently purge operational records via Super Admin server endpoint `/api/db/firestore/wipe-operational`
 */
export async function wipeFirestoreCollectionsExceptSettings(preserveStaffId?: string): Promise<{
  success: boolean;
  deletedCount: number;
  errors: string[];
}> {
  if (!isFirestoreActive()) {
    return { success: true, deletedCount: 0, errors: [] };
  }

  const res = await callFirestoreServerEndpoint<{
    deletedCount?: number;
    errors?: string[];
  }>(
    '/api/db/firestore/wipe-operational',
    { preserveStaffId },
    25000
  );

  if (!res.ok) {
    return {
      success: false,
      deletedCount: 0,
      errors: [res.error || 'Firestore operational wipe denied or failed.'],
    };
  }

  return {
    success: !res.data?.errors || res.data.errors.length === 0,
    deletedCount: Number(res.data?.deletedCount || 0),
    errors: res.data?.errors || [],
  };
}

/**
 * Push all local application datasets to Firestore via authenticated Super Admin server `/api/db/firestore/push-migration`
 */
export async function pushAllLocalDataToFirestore(data: Record<string, any>): Promise<{ success: boolean; pushedCount: number; errors: string[] }> {
  const toDocs = <T extends Record<string, any>>(items?: T[], idField = 'id') =>
    (Array.isArray(items) ? items : [])
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const id = String(
          item[idField] ||
            item.id ||
            item.customerId ||
            item.staffId ||
            item.idempotencyKey ||
            ''
        );
        if (!id) return null;
        return { id, data: sanitizeFirestorePayload(item) };
      })
      .filter((x): x is { id: string; data: T } => Boolean(x));

  const collections: Record<string, Array<{ id: string; data: Record<string, any> }>> = {
    staffUsers: toDocs(data.staffUsers),
    storeSettings: data.storeSettings
      ? [{ id: 'global_config', data: sanitizeFirestorePayload(sanitizeSettingsForCloud(data.storeSettings)) }]
      : [],
    locations: toDocs(data.locations),
    fabrics: toDocs(Array.isArray(data.fabrics) ? data.fabrics.map(sanitizeFabricForFirestoreRule) : []),
    customers: toDocs(data.customers),
    suppliers: toDocs(data.suppliers),
    supplierTransactions: toDocs(data.supplierTransactions),
    supplierPaymentReminders: toDocs(data.supplierPaymentReminders),
    vendorReturns: toDocs(data.vendorReturns),
    sales: toDocs(data.sales),
    returns: toDocs(data.returns),
    returnVouchers: toDocs(data.returnVouchers),
    bankAccounts: toDocs(data.bankAccounts),
    cashTransactions: toDocs(data.cashTransactions),
    handExchanges: toDocs(data.handExchanges),
    posShifts: toDocs(data.posShifts || data.shifts),
    dayClosingReports: toDocs(data.dayClosingReports),
    customerCreditAccounts: toDocs(data.customerCreditAccounts, 'customerId'),
    customerCreditTxs: toDocs(data.customerCreditTxs),
    tailoringOrders: toDocs(data.tailoringOrders),
    cheques: toDocs(data.cheques),
    wholesaleOrders: toDocs(data.wholesaleOrders),
    purchaseOrders: toDocs(data.purchaseOrders),
    inwardPurchaseOrders: toDocs(data.inwardPurchaseOrders),
    goodsReceivedNotes: toDocs(data.goodsReceivedNotes),
    rfqs: toDocs(data.rfqs),
    supplierQuotations: toDocs(data.supplierQuotations),
    supplierInvoices: toDocs(data.supplierInvoices),
    paymentAllocations: toDocs(data.paymentAllocations),
    stockTransfers: toDocs(data.stockTransfers),
    stockTransferNotes: toDocs(data.stockTransferNotes),
    interBranchSettlements: toDocs(data.interBranchSettlements),
    warehouseLocations: toDocs(data.warehouseLocations),
    chartOfAccounts: toDocs(data.chartOfAccounts),
    fiscalPeriods: toDocs(data.fiscalPeriods),
    stockBalances: toDocs(data.stockBalances),
    stockMovements: toDocs(data.stockMovements),
    inventoryCostSnapshots: toDocs(data.inventoryCostSnapshots),
    journalEntries: toDocs(data.journalEntries),
    journalLines: toDocs(data.journalLines),
    auditEvents: toDocs(data.auditEvents),
    activityLogs: toDocs(data.activityLogs),
    pricingRules: toDocs(data.pricingRules),
    storefrontOrders: toDocs(data.storefrontOrders),
    storefrontSessions: toDocs(data.storefrontSessions),
    branchChats: toDocs(data.branchChats),
    whatsAppNotifications: toDocs(data.whatsAppNotifications),
    whatsAppCampaigns: toDocs(data.whatsAppCampaigns),
    whatsAppCrmRules: toDocs(data.whatsAppCrmRules),
    fabricRemnants: toDocs(data.fabricRemnants),
    floatDiscrepancyAlerts: toDocs(data.floatDiscrepancyAlerts),
    systemAlerts: toDocs(data.systemAlerts),
  };

  // Only include non-empty collections to avoid unnecessary server payload work
  const filteredCollections: Record<string, Array<{ id: string; data: Record<string, any> }>> = {};
  for (const [k, docs] of Object.entries(collections)) {
    if (docs.length > 0) filteredCollections[k] = docs;
  }

  const res = await callFirestoreServerEndpoint<{
    successCount?: number;
    errorCount?: number;
  }>('/api/db/firestore/push-migration', { collections: filteredCollections }, 60000);

  if (!res.ok) {
    return {
      success: false,
      pushedCount: 0,
      errors: [res.error || 'Server Firestore migration failed.'],
    };
  }

  return {
    success: Number(res.data?.errorCount || 0) === 0,
    pushedCount: Number(res.data?.successCount || 0),
    errors:
      Number(res.data?.errorCount || 0) > 0
        ? [`${res.data?.errorCount} record(s) failed server migration validation.`]
        : [],
  };
}

/**
 * Super Admin full system backup export from authoritative Firestore database.
 */
export async function exportAllDataFromFirestore(): Promise<{
  success: boolean;
  snapshot?: Record<string, any>;
  totalRecords: number;
  errors: string[];
}> {
  const res = await callFirestoreServerEndpoint<{
    snapshot?: Record<string, any>;
    totalRecords?: number;
    errors?: string[];
  }>('/api/db/firestore/export-backup', {}, 45000);

  if (!res.ok || !res.data?.snapshot) {
    return {
      success: false,
      totalRecords: 0,
      errors: [res.error || 'Server Firestore backup export failed.'],
    };
  }

  return {
    success: true,
    snapshot: res.data.snapshot,
    totalRecords: Number(res.data.totalRecords || 0),
    errors: Array.isArray(res.data.errors) ? res.data.errors : [],
  };
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

/**
 * Structured Firestore error logger & diagnostic formatter for permission/rule failures
 */
export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/**
 * Atomically apply stock deltas for one or more fabrics at a branch inside a Firestore runTransaction().
 * Prevents multi-register race conditions from overwriting concurrent meterage deductions or returns.
 */
export async function applyAtomicFabricStockDeltasToFirestore(
  _deltasByFabricId: Record<string, number>,
  _locationId: string,
  _fallbackFabricsById?: Record<string, FabricItem>
): Promise<boolean> {
  console.warn('[Security] Direct client /fabrics stock mutation is locked. Use server-authoritative /api/erp/stock/adjust or transactional ERP endpoints.');
  return false;
}

