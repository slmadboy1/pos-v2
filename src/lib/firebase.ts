import { initializeApp, getApps, getApp } from 'firebase/app';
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
import firebaseConfig from '../../firebase-applet-config.json';
import {
  isFirestoreActive,
  recordBlockedCrossDatabaseAttempt,
  getActiveDatabaseProvider,
} from './databaseRouter';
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
} from '../types';

// Silence internal Firestore SDK retry and transient connection warnings so browser stays clean
setLogLevel('silent');

// Initialize Firebase App
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

// Initialize Firestore with specific database ID and auto-detected long-polling for proxy/iframe environments
function initFirestore() {
  const rawId = (firebaseConfig as any).firestoreDatabaseId;
  const databaseId = rawId && rawId !== '(default)' ? rawId : undefined;
  try {
    return databaseId
      ? initializeFirestore(app, { experimentalAutoDetectLongPolling: true }, databaseId)
      : initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
  } catch (_err) {
    try {
      return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
    } catch {
      return getFirestore(app);
    }
  }
}

export const db = initFirestore();

// Startup connectivity verification per Firestore SDK validation pattern
export async function testConnection(): Promise<void> {
  if (typeof window === 'undefined' || !isFirestoreActive()) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

const isVitestRuntime =
  (typeof process !== 'undefined' && Boolean(process.env?.VITEST)) ||
  Boolean((import.meta as any)?.vitest);

if (typeof window !== 'undefined' && !isVitestRuntime && isFirestoreActive()) {
  void testConnection();
}

// Initialize Firebase Auth for secure authenticated rules verification
export const auth = getAuth(app);
let authInitPromise: Promise<any> | null = null;

export function ensureAuthReady(): Promise<any> {
  if (auth.currentUser) return Promise.resolve(auth.currentUser);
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

// Trigger initial anonymous auth immediately (skip inside Vitest unit runs)
if (!isVitestRuntime) {
  ensureAuthReady();
}

export const TERMINAL_SESSIONS_COLLECTION = 'terminalSessions';

let terminalSessionSyncPromise: Promise<boolean> | null = null;
let terminalSessionSynced = false;

export function waitForTerminalSessionReady(): Promise<boolean> {
  return terminalSessionSyncPromise || Promise.resolve(terminalSessionSynced);
}

/**
 * Synchronize the active terminal session with Firestore for database-level RBAC enforcement
 */
export function syncActiveTerminalSession(user: { id: string; username: string; role: string; assignedLocationId?: string }): Promise<boolean> {
  if (!isFirestoreActive()) return Promise.resolve(false);
  const run = async (): Promise<boolean> => {
    try {
      const firebaseUser = await ensureAuthReady();
      if (!firebaseUser?.uid) {
        terminalSessionSynced = false;
        return false;
      }
      const sessionRef = doc(db, TERMINAL_SESSIONS_COLLECTION, firebaseUser.uid);
      await setDoc(
        sessionRef,
        {
          uid: firebaseUser.uid,
          staffId: user.id,
          username: user.username,
          role: user.role,
          assignedLocationId: user.assignedLocationId || 'all',
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      terminalSessionSynced = true;
      return true;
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
 * Load all fabrics from Firestore.
 * Returns FabricItem[] if found, [] if empty, and null if an error occurred (e.g. offline).
 */
export async function fetchFabricsFromFirestore(): Promise<FabricItem[] | null> {
  try {
    await ensureAuthReady();
    await waitForTerminalSessionReady();
    const colRef = collection(db, FABRICS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 15000);
    if (snap.empty) return [];
    const items: FabricItem[] = [];
    snap.forEach((docSnap) => {
      items.push(docSnap.data() as FabricItem);
    });
    return items;
  } catch (err) {
    console.warn('[Firestore DB] fetchFabrics notice:', err);
    // Seamless fallback to local storage
    return null;
  }
}

/**
 * Save or update a single fabric in Firestore
 */
export async function saveFabricToFirestore(fabric: FabricItem): Promise<boolean> {
  try {
    const docRef = doc(db, FABRICS_COLLECTION, fabric.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(fabric), { merge: true }), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveFabric error:', err);
    return false;
  }
}

/**
 * Delete a fabric from Firestore
 */
export async function deleteFabricFromFirestore(id: string): Promise<boolean> {
  if (!id) return false;
  try {
    await ensureAuthReady();
    await waitForTerminalSessionReady();
    const docRef = doc(db, FABRICS_COLLECTION, id);
    await withTimeout(deleteDoc(docRef), 8000);
    return true;
  } catch (err) {
    console.warn(`[Firestore DB] Failed to delete fabric ${id}:`, err);
    return false;
  }
}

/**
 * Batch seed initial fabrics to Firestore
 */
export async function seedFabricsToFirestore(fabrics: FabricItem[]): Promise<boolean> {
  try {
    const chunkSize = 400;
    for (let i = 0; i < fabrics.length; i += chunkSize) {
      const chunk = fabrics.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      chunk.forEach((f) => {
        const docRef = doc(db, FABRICS_COLLECTION, f.id);
        batch.set(docRef, sanitizeFirestorePayload(f), { merge: true });
      });
      await withTimeout(batch.commit(), 8000);
    }
    return true;
  } catch (err) {
    console.warn('[Firestore DB] seedFabrics error:', err);
    return false;
  }
}

/**
 * Fetch staff users from Firestore.
 * Returns StaffUser[] if found, [] if empty, and null if an error occurred (e.g. offline).
 */
export async function fetchStaffUsersFromFirestore(): Promise<StaffUser[] | null> {
  try {
    await ensureAuthReady();
    await waitForTerminalSessionReady();
    const colRef = collection(db, STAFF_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 12000);
    if (snap.empty) return [];
    const users: StaffUser[] = [];
    snap.forEach((docSnap) => {
      users.push(docSnap.data() as StaffUser);
    });
    return users;
  } catch {
    // Seamless fallback to local storage
    return null;
  }
}

/**
/**
 * Sanitizes staff records so cleartext passwords and PINs are never exposed in cloud databases
 */
export function sanitizeStaffForCloud(user: StaffUser): StaffUser {
  return {
    ...user,
    password: user.password ? `[SECURED_${user.password.length}]` : '',
    pin: user.pin ? `[SECURED_PIN_${user.pin.length}]` : '',
  };
}

/**
 * Save or update a staff user in Firestore
 */
export async function saveStaffUserToFirestore(user: StaffUser): Promise<boolean> {
  try {
    const cleanUser = sanitizeFirestorePayload(sanitizeStaffForCloud(user));
    const docRef = doc(db, STAFF_COLLECTION, user.id);
    await withTimeout(setDoc(docRef, cleanUser, { merge: true }), 3000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Delete a staff user from Firestore
 */
export async function deleteStaffUserFromFirestore(id: string): Promise<boolean> {
  try {
    const docRef = doc(db, STAFF_COLLECTION, id);
    await withTimeout(deleteDoc(docRef), 3000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Seed initial staff users to Firestore
 */
export async function seedStaffUsersToFirestore(users: StaffUser[]): Promise<boolean> {
  try {
    const batch = writeBatch(db);
    users.forEach((u) => {
      const cleanUser = sanitizeFirestorePayload(sanitizeStaffForCloud(u));
      const docRef = doc(db, STAFF_COLLECTION, u.id);
      batch.set(docRef, cleanUser, { merge: true });
    });
    await withTimeout(batch.commit(), 5000);
    return true;
  } catch {
    return false;
  }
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
  if (typeof fetch !== 'function' || !firebaseConfig.projectId) return null;
  const rawDb = (firebaseConfig as any).firestoreDatabaseId;
  const dbName = rawDb && rawDb.trim() ? rawDb.trim() : '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbName)}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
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

  const docRef = doc(db, SETTINGS_COLLECTION, 'global_config');
  try {
    const snap = await withTimeout(getDoc(docRef), 15000);
    if (!snap.exists()) return null;
    const settings = snap.data() as StoreSettings;

    // Check if dedicated branding assets doc has newer or extra logos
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
        path: `${SETTINGS_COLLECTION}/global_config`,
        authInfo: {
          userId: auth.currentUser?.uid || null,
          email: auth.currentUser?.email || null,
          emailVerified: auth.currentUser?.emailVerified ?? null,
          isAnonymous: auth.currentUser?.isAnonymous ?? null,
          tenantId: auth.currentUser?.tenantId || null,
          providerInfo:
            auth.currentUser?.providerData?.map((provider) => ({
              providerId: provider.providerId,
              email: provider.email,
            })) || [],
        },
      };
      console.warn('[Firestore DB] storeSettings permission diagnostic:', JSON.stringify(errInfo));
      return null;
    }

    // Fallback 1: check Firestore SDK local cache if already hydrated by listener
    try {
      const cachedSnap = await getDocFromCache(docRef);
      if (cachedSnap.exists()) {
        return cachedSnap.data() as StoreSettings;
      }
    } catch {
      // Cache miss
    }

    // Fallback 2: direct Firestore REST fetch when WebChannel/long-polling stalls on large payloads
    const restSettings = await fetchPublicDocViaFirestoreRest<StoreSettings>(
      SETTINGS_COLLECTION,
      'global_config',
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
  return safe;
}

/**
 * Save store settings to Firestore DB with deep payload sanitization
 */
export async function saveStoreSettingsToFirestore(settings: StoreSettings): Promise<boolean> {
  // Ensure anonymous auth is active before writing to satisfy security rules
  await ensureAuthReady();

  try {
    const cleanSettings = sanitizeFirestorePayload({
      ...sanitizeSettingsForCloud(settings),
      lastSavedToDbAt: new Date().toISOString(),
    });
    const docRef = doc(db, SETTINGS_COLLECTION, 'global_config');
    await withTimeout(setDoc(docRef, cleanSettings, { merge: true }), 10000);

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
    // If saving full settings failed (e.g. payload too large due to base64 images), strip heavy strings across the entire structure
    try {
      const lightweightSettings = sanitizeFirestorePayload({
        ...stripOversizedStrings(settings, 12000),
        lastSavedToDbAt: new Date().toISOString(),
      });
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
  try {
    const docRef = doc(db, SETTINGS_COLLECTION, 'global_config');
    const unsubscribe = onSnapshot(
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
    return unsubscribe;
  } catch (err) {
    console.warn('[Firestore DB] Subscribe settings error:', err);
    return () => {};
  }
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
      friendlyError = `Missing or insufficient permissions: Firestore rejected access because Security Rules on project "${firebaseConfig.projectId}" are currently blocking reads/writes. Please deploy firestore.rules and enable Anonymous Authentication.`;
    }
    return {
      success: false,
      latencyMs: Date.now() - start,
      error: friendlyError,
    };
  }
}

/**
 * Save a sales invoice to Firestore
 */
export async function saveSaleToFirestore(sale: SaleTransaction): Promise<boolean> {
  try {
    const docRef = doc(db, SALES_COLLECTION, sale.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(sale), { merge: true }), 3000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Delete a sales invoice from Firestore
 */
export async function deleteSaleFromFirestore(saleId: string): Promise<boolean> {
  try {
    const docRef = doc(db, SALES_COLLECTION, saleId);
    await withTimeout(deleteDoc(docRef), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to delete sale from Firestore:', err);
    return false;
  }
}

/**
 * Load all sales invoices from Firestore DB
 */
export async function fetchSalesFromFirestore(): Promise<SaleTransaction[] | null> {
  try {
    const colRef = collection(db, SALES_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 5000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as SaleTransaction);
  } catch (err) {
    console.warn('[Firestore DB] Failed to fetch sales:', err);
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
 * Save or update a POS shift in Firestore DB
 */
export async function saveShiftToFirestore(shift: PosShift): Promise<boolean> {
  try {
    const cleanShift = sanitizeFirestorePayload(shift);
    const docRef = doc(db, SHIFTS_COLLECTION, shift.id);
    await withTimeout(setDoc(docRef, cleanShift, { merge: true }), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to save shift to DB:', err);
    return false;
  }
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
      if (disposed) return;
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
  try {
    const docRef = doc(db, SHIFTS_COLLECTION, id);
    await withTimeout(deleteDoc(docRef), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to delete shift from DB:', err);
    return false;
  }
}

/**
 * Purge/clear all POS shifts and float discrepancy alerts from Firestore DB
 */
export async function clearAllShiftsFromFirestore(): Promise<boolean> {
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
      if (disposed) return;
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
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId || null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
  };
  console.warn(
    `[Firestore DB] systemAlerts ${operationType} ${isPerm ? '(cloud sync paused 60s — local DB active)' : 'notice'} [project=${firebaseConfig.projectId}, terminalSessionSynced=${terminalSessionSynced}]:`,
    JSON.stringify({
      ...info,
      hint: !auth.currentUser
        ? `Enable Anonymous Sign-in in Firebase Console (Authentication → Sign-in method) and publish firestore.rules for project "${firebaseConfig.projectId}".`
        : `Copy & publish updated firestore.rules (including /systemAlerts/{alertId}) in Settings → Database & Migration → Copy Firestore Rules for project "${firebaseConfig.projectId}".`,
    })
  );
}

export async function saveSystemAlertToFirestore(alert: SystemAlertRecord, forceRetry = false): Promise<boolean> {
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
      if (disposed) return;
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
  try {
    const colRef = collection(db, BRANCH_CHATS_COLLECTION);
    const unsubscribe = onSnapshot(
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
    return unsubscribe;
  } catch (err) {
    console.warn('[Firestore DB] Subscribe branchChats error:', err);
    return () => {};
  }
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
  console.warn('[Firestore DB] Real-time storefrontSessions read paused (using local analytics):', {
    error: msg,
    projectId: firebaseConfig.projectId,
    path: STOREFRONT_SESSIONS_COLLECTION,
    operationType,
    authUid: auth.currentUser?.uid || null,
    isAnonymous: auth.currentUser?.isAnonymous ?? null,
    terminalSessionSynced,
    hint: !auth.currentUser
      ? `Enable Anonymous Sign-in in Firebase Console (Authentication → Sign-in method) and publish firestore.rules for project "${firebaseConfig.projectId}".`
      : `Publish firestore.rules (including /storefrontSessions/{sessionId}) in Firebase Console for project "${firebaseConfig.projectId}".`,
  });
}

/**
 * Fetch all website storefront visitor sessions from Firestore DB (Staff only)
 */
export async function fetchStorefrontSessionsFromFirestore(): Promise<StorefrontVisitorSession[] | null> {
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
        console.warn('[Firestore DB] Failed to save storefrontSession to DB (paused cloud sync for 60s; local analytics active):', {
          error: msg,
          projectId: firebaseConfig.projectId,
          path: `${STOREFRONT_SESSIONS_COLLECTION}/${session.id}`,
          operationType: 'write',
          authUid: auth.currentUser?.uid || null,
          isAnonymous: auth.currentUser?.isAnonymous ?? null,
          hint: `Publish the /storefrontSessions/{sessionId} rule from firestore.rules to Firebase Console (project "${firebaseConfig.projectId}").`,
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
      if (disposed) return;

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
    const colRef = collection(db, CUSTOMER_CREDIT_ACCOUNTS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as CustomerCreditAccount);
  } catch (err) {
    console.warn('[Firestore DB] Failed to fetch customerCreditAccounts:', err);
    return null;
  }
}

/**
 * Save or update a customer credit account in Firestore DB
 */
export async function saveCustomerCreditAccountToFirestore(account: CustomerCreditAccount): Promise<boolean> {
  try {
    const clean = sanitizeFirestorePayload(account);
    const docRef = doc(db, CUSTOMER_CREDIT_ACCOUNTS_COLLECTION, account.customerId);
    await withTimeout(setDoc(docRef, clean, { merge: true }), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to save customerCreditAccount:', err);
    return false;
  }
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
 * Save a customer credit transaction to Firestore DB
 */
export async function saveCustomerCreditTxToFirestore(tx: CustomerCreditTransaction): Promise<boolean> {
  try {
    const clean = sanitizeFirestorePayload(tx);
    const docRef = doc(db, CUSTOMER_CREDIT_TXS_COLLECTION, tx.id);
    await withTimeout(setDoc(docRef, clean, { merge: true }), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to save customerCreditTx:', err);
    return false;
  }
}

// ============================================================================
// BANK ACCOUNTS & CASH MOVEMENTS
// ============================================================================

/**
 * Fetch all bank accounts from Firestore DB
 */
export async function fetchBankAccountsFromFirestore(): Promise<BankAccount[] | null> {
  try {
    const colRef = collection(db, BANK_ACCOUNTS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as BankAccount);
  } catch (err) {
    console.warn('[Firestore DB] Failed to fetch bankAccounts:', err);
    return null;
  }
}

/**
 * Save or update a bank account in Firestore DB
 */
export async function saveBankAccountToFirestore(account: BankAccount): Promise<boolean> {
  try {
    const clean = sanitizeFirestorePayload(account);
    const docRef = doc(db, BANK_ACCOUNTS_COLLECTION, account.id);
    await withTimeout(setDoc(docRef, clean, { merge: true }), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to save bankAccount:', err);
    return false;
  }
}

/**
 * Delete a bank account from Firestore DB
 */
export async function deleteBankAccountFromFirestore(accountId: string): Promise<boolean> {
  try {
    const docRef = doc(db, BANK_ACCOUNTS_COLLECTION, accountId);
    await withTimeout(deleteDoc(docRef), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to delete bankAccount:', err);
    return false;
  }
}

/**
 * Fetch all cash transactions from Firestore DB
 */
export async function fetchCashTransactionsFromFirestore(): Promise<CashTransaction[] | null> {
  try {
    const colRef = collection(db, CASH_TRANSACTIONS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as CashTransaction);
  } catch (err) {
    console.warn('[Firestore DB] Failed to fetch cashTransactions:', err);
    return null;
  }
}

/**
 * Save a cash transaction to Firestore DB
 */
export async function saveCashTransactionToFirestore(tx: CashTransaction): Promise<boolean> {
  try {
    const clean = sanitizeFirestorePayload(tx);
    const docRef = doc(db, CASH_TRANSACTIONS_COLLECTION, tx.id);
    await withTimeout(setDoc(docRef, clean, { merge: true }), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to save cashTransaction:', err);
    return false;
  }
}

/**
 * Delete a cash transaction from Firestore DB
 */
export async function deleteCashTransactionFromFirestore(txId: string): Promise<boolean> {
  try {
    const docRef = doc(db, CASH_TRANSACTIONS_COLLECTION, txId);
    await withTimeout(deleteDoc(docRef), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to delete cashTransaction:', err);
    return false;
  }
}

/**
 * Clear all cash transactions from Firestore DB
 */
export async function clearAllCashTransactionsFromFirestore(): Promise<boolean> {
  try {
    const colRef = collection(db, CASH_TRANSACTIONS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 6000);
    for (let i = 0; i < snap.docs.length; i += 450) {
      const chunk = snap.docs.slice(i, i + 450);
      const batch = writeBatch(db);
      chunk.forEach((d) => batch.delete(d.ref));
      await withTimeout(batch.commit(), 8000);
    }
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to clear all cashTransactions:', err);
    return false;
  }
}

// ============================================================================
// CUSTOMERS & SUPPLIERS
// ============================================================================

/**
 * Fetch all customers from Firestore DB
 */
export async function fetchCustomersFromFirestore(): Promise<Customer[] | null> {
  try {
    const colRef = collection(db, CUSTOMERS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 4000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as Customer);
  } catch (err) {
    console.warn('[Firestore DB] Failed to fetch customers:', err);
    return null;
  }
}

/**
 * Save or update a customer in Firestore DB
 */
export async function saveCustomerToFirestore(cust: Customer): Promise<boolean> {
  try {
    const clean = sanitizeFirestorePayload(cust);
    const docRef = doc(db, CUSTOMERS_COLLECTION, cust.id);
    await withTimeout(setDoc(docRef, clean, { merge: true }), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to save customer:', err);
    return false;
  }
}

/**
 * Delete a customer from Firestore DB
 */
export async function deleteCustomerFromFirestore(customerId: string): Promise<boolean> {
  try {
    const docRef = doc(db, CUSTOMERS_COLLECTION, customerId);
    await withTimeout(deleteDoc(docRef), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to delete customer:', err);
    return false;
  }
}

/**
 * Fetch all suppliers from Firestore DB
 */
export async function fetchSuppliersFromFirestore(): Promise<Supplier[] | null> {
  try {
    await ensureAuthReady();
    await waitForTerminalSessionReady();
    const colRef = collection(db, SUPPLIERS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 10000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as Supplier);
  } catch (err) {
    console.warn('[Firestore DB] Failed to fetch suppliers:', err);
    return null;
  }
}

/**
 * Save or update a supplier in Firestore DB
 */
export async function saveSupplierToFirestore(sup: Supplier): Promise<boolean> {
  try {
    await ensureAuthReady();
    const safeSup: Supplier = {
      ...sup,
      name: String(sup.name || 'Vendor').trim().slice(0, 150) || 'Vendor',
    };
    const clean = sanitizeFirestorePayload(safeSup);
    const docRef = doc(db, SUPPLIERS_COLLECTION, sup.id);
    await withTimeout(setDoc(docRef, clean, { merge: true }), 8000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to save supplier:', err);
    return false;
  }
}

/**
 * Delete a supplier from Firestore DB
 */
export async function deleteSupplierFromFirestore(supplierId: string): Promise<boolean> {
  if (!supplierId) return false;
  try {
    await ensureAuthReady();
    await waitForTerminalSessionReady();
    const docRef = doc(db, SUPPLIERS_COLLECTION, supplierId);
    await withTimeout(deleteDoc(docRef), 8000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to delete supplier:', err);
    return false;
  }
}

/**
 * Cascade-delete a supplier and all vendor-linked ledgers/orders from Firestore,
 * and unlink supplierId/supplierName from any catalog fabrics referencing the vendor.
 * Primary supplier deletion executes independently first so child permission/rule
 * restrictions or batch limits never roll back deletion of the supplier record itself.
 */
export async function deleteSupplierCascadeFromFirestore(
  supplierId: string,
  supplierName?: string
): Promise<boolean> {
  if (!supplierId) return false;
  let supplierDeleted = false;
  try {
    await ensureAuthReady();
    await waitForTerminalSessionReady();

    // 1. Delete supplier master document independently so child collection rules cannot abort it
    await withTimeout(deleteDoc(doc(db, SUPPLIERS_COLLECTION, supplierId)), 8000);
    supplierDeleted = true;
  } catch (err) {
    console.warn(`[Firestore DB] Failed primary supplier delete (${supplierId}):`, err);
    return false;
  }

  // Helper to chunk-delete docs returned by a query without failing other collections
  const deleteQueryDocsChunked = async (colName: string, fieldName: string, fieldVal: string) => {
    try {
      const snap = await withTimeout(
        getDocs(query(collection(db, colName), where(fieldName, '==', fieldVal))),
        6000
      );
      if (snap.empty) return;
      const CHUNK_SIZE = 400;
      for (let i = 0; i < snap.docs.length; i += CHUNK_SIZE) {
        const chunk = snap.docs.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((d) => batch.delete(d.ref));
        await withTimeout(batch.commit(), 8000);
      }
    } catch (err) {
      console.warn(`[Firestore DB] Cascade cleanup notice for ${colName} (${fieldVal}):`, err);
    }
  };

  // 2. Best-effort cleanup of vendor-scoped operational collections
  await deleteQueryDocsChunked(SUPPLIER_TXS_COLLECTION, 'supplierId', supplierId);
  await deleteQueryDocsChunked(INWARD_PO_COLLECTION, 'supplierId', supplierId);
  await deleteQueryDocsChunked(GRN_COLLECTION, 'supplierId', supplierId);

  if (supplierName) {
    await deleteQueryDocsChunked(PURCHASE_ORDERS_COLLECTION, 'supplierName', supplierName);
  }

  // 3. Unlink supplier metadata on catalog fabrics safely in chunks (keep physical stock intact)
  try {
    const fabricSnap = await withTimeout(
      getDocs(query(collection(db, FABRICS_COLLECTION), where('supplierId', '==', supplierId))),
      6000
    );
    if (!fabricSnap.empty) {
      const CHUNK_SIZE = 400;
      for (let i = 0; i < fabricSnap.docs.length; i += CHUNK_SIZE) {
        const chunk = fabricSnap.docs.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((d) => {
          const safeFabric = sanitizeFabricForFirestoreRule({
            ...(d.data() as FabricItem),
            supplierId: '',
            supplierName: '',
          });
          batch.set(d.ref, sanitizeFirestorePayload(safeFabric), { merge: true });
        });
        await withTimeout(batch.commit(), 8000);
      }
    }
  } catch (err) {
    console.warn(`[Firestore DB] Fabric unlink notice during supplier delete (${supplierId}):`, err);
  }

  return supplierDeleted;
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
  try {
    const docRef = doc(db, TAILORING_COLLECTION, order.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(order), { merge: true }), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveTailoringOrder error:', err);
    return false;
  }
}

export async function deleteTailoringOrderFromFirestore(id: string): Promise<boolean> {
  try {
    const docRef = doc(db, TAILORING_COLLECTION, id);
    await withTimeout(deleteDoc(docRef), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] deleteTailoringOrder error:', err);
    return false;
  }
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
  try {
    const docRef = doc(db, CHEQUES_COLLECTION, cheque.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(cheque), { merge: true }), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveCheque error:', err);
    return false;
  }
}

export async function deleteChequeFromFirestore(id: string): Promise<boolean> {
  try {
    const docRef = doc(db, CHEQUES_COLLECTION, id);
    await withTimeout(deleteDoc(docRef), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] deleteCheque error:', err);
    return false;
  }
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
  try {
    const docRef = doc(db, WHOLESALE_COLLECTION, order.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(order), { merge: true }), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveWholesaleOrder error:', err);
    return false;
  }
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
  try {
    const docRef = doc(db, PURCHASE_ORDERS_COLLECTION, order.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(order), { merge: true }), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] savePurchaseOrder error:', err);
    return false;
  }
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
  try {
    const docRef = doc(db, INWARD_PO_COLLECTION, order.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(order), { merge: true }), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveInwardPurchaseOrder error:', err);
    return false;
  }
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
  try {
    const docRef = doc(db, GRN_COLLECTION, grn.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(grn), { merge: true }), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveGoodsReceivedNote error:', err);
    return false;
  }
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
  try {
    const docRef = doc(db, STOCK_TRANSFERS_COLLECTION, transfer.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(transfer), { merge: true }), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveStockTransfer error:', err);
    return false;
  }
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
  try {
    const docRef = doc(db, STOCK_TRANSFER_NOTES_COLLECTION, note.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(note), { merge: true }), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveStockTransferNote error:', err);
    return false;
  }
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
  try {
    const docRef = doc(db, RETURNS_COLLECTION, returnRec.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(returnRec), { merge: true }), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveReturn error:', err);
    return false;
  }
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
  try {
    await ensureAuthReady();
    const docRef = doc(db, RETURN_VOUCHERS_COLLECTION, voucher.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(voucher), { merge: true }), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveReturnVoucher error:', err);
    return false;
  }
}

export async function deleteReturnVoucherFromFirestore(voucherId: string): Promise<boolean> {
  try {
    await ensureAuthReady();
    const docRef = doc(db, RETURN_VOUCHERS_COLLECTION, voucherId);
    await withTimeout(deleteDoc(docRef), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] deleteReturnVoucher error:', err);
    return false;
  }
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
      if (disposed) return;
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
  try {
    const docRef = doc(db, DAY_CLOSING_COLLECTION, report.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(report), { merge: true }), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveDayClosingReport error:', err);
    return false;
  }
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
  try {
    const docRef = doc(db, INTER_BRANCH_COLLECTION, entry.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(entry), { merge: true }), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveInterBranchSettlement error:', err);
    return false;
  }
}

export async function fetchSupplierTransactionsFromFirestore(): Promise<SupplierTransaction[] | null> {
  try {
    await ensureAuthReady();
    const colRef = collection(db, SUPPLIER_TXS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef), 10000);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as SupplierTransaction);
  } catch (err) {
    console.warn('[Firestore DB] fetchSupplierTransactions error:', err);
    return null;
  }
}

export async function saveSupplierTransactionToFirestore(tx: SupplierTransaction): Promise<boolean> {
  try {
    await ensureAuthReady();
    const amt = Number(tx.amount);
    const cleanTx: SupplierTransaction = {
      ...tx,
      supplierId: String(tx.supplierId || 'unknown').trim().slice(0, 128) || 'unknown',
      amount: Number.isFinite(amt) && amt >= 0 ? Math.min(100000000, amt) : 0,
    };
    const docRef = doc(db, SUPPLIER_TXS_COLLECTION, tx.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(cleanTx), { merge: true }), 12000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveSupplierTransaction error:', err);
    return false;
  }
}

export async function bulkSaveSupplierTransactionsToFirestore(txsList: SupplierTransaction[]): Promise<boolean> {
  if (!txsList || txsList.length === 0) return true;
  try {
    await ensureAuthReady();
    for (let i = 0; i < txsList.length; i += 200) {
      const chunk = txsList.slice(i, i + 200);
      const batch = writeBatch(db);
      chunk.forEach((tx) => {
        const amt = Number(tx.amount);
        const cleanTx: SupplierTransaction = {
          ...tx,
          supplierId: String(tx.supplierId || 'unknown').trim().slice(0, 128) || 'unknown',
          amount: Number.isFinite(amt) && amt >= 0 ? Math.min(100000000, amt) : 0,
        };
        const docRef = doc(db, SUPPLIER_TXS_COLLECTION, tx.id);
        batch.set(docRef, sanitizeFirestorePayload(cleanTx), { merge: true });
      });
      await withTimeout(batch.commit(), 15000);
    }
    return true;
  } catch (err) {
    console.warn('[Firestore DB] bulkSaveSupplierTransactions error:', err);
    return false;
  }
}

export async function deleteSupplierTransactionFromFirestore(id: string): Promise<boolean> {
  if (!id) return false;
  try {
    await ensureAuthReady();
    await waitForTerminalSessionReady();
    const docRef = doc(db, SUPPLIER_TXS_COLLECTION, id);
    await withTimeout(deleteDoc(docRef), 8000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] deleteSupplierTransaction error:', err);
    return false;
  }
}

export async function clearAllSupplierTransactionsFromFirestore(): Promise<boolean> {
  try {
    await ensureAuthReady();
    const colRef = collection(db, SUPPLIER_TXS_COLLECTION);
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
    console.warn('[Firestore DB] clearAllSupplierTransactions error:', err);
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
  try {
    const docRef = doc(db, ACTIVITY_LOGS_COLLECTION, log.id);
    await withTimeout(setDoc(docRef, sanitizeFirestorePayload(log), { merge: true }), 3500);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] saveActivityLog error:', err);
    return false;
  }
}

export async function deleteActivityLogFromFirestore(id: string): Promise<boolean> {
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

export async function bulkSaveFabricsToFirestore(fabricsList: FabricItem[]): Promise<boolean> {
  if (!fabricsList || fabricsList.length === 0) return true;
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return false;
  }
  try {
    await ensureAuthReady();
    const CHUNK_SIZE = 400;
    for (let i = 0; i < fabricsList.length; i += CHUNK_SIZE) {
      const chunk = fabricsList.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((f) => {
        if (!f || !f.id) return;
        const docRef = doc(db, FABRICS_COLLECTION, f.id);
        batch.set(docRef, sanitizeFirestorePayload(sanitizeFabricForFirestoreRule(f)), { merge: true });
      });
      await withTimeout(batch.commit(), 25000);
    }
    return true;
  } catch (err) {
    console.warn('[Firestore DB] bulkSaveFabrics error:', err);
    return false;
  }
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
export async function executeAtomicCreditSettlement(
  payload: AtomicCreditSettlementPayload
): Promise<AtomicCreditSettlementResult> {
  const {
    customerId,
    amount,
    paymentMode,
    receiptNumber,
    notes,
    handledBy,
    destinationType = 'cash_drawer',
    bankAccountId,
    shiftId,
    locationId,
    fromDetails,
    toDetails,
  } = payload;

  const nowIso = new Date().toISOString();
  const dateStr = nowIso.replace('T', ' ').slice(0, 19);
  const creditTxId = payload.creditTxId || `cctx_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const cashTxId = payload.cashTxId || `csh_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

  try {
    const result = await runTransaction(db, async (transaction) => {
      // Step 1: All reads must happen before any writes
      const accountRef = doc(db, CUSTOMER_CREDIT_ACCOUNTS_COLLECTION, customerId);
      const custRef = doc(db, CUSTOMERS_COLLECTION, customerId);
      const shiftRef = shiftId ? doc(db, SHIFTS_COLLECTION, shiftId) : null;
      const bankRef = bankAccountId ? doc(db, BANK_ACCOUNTS_COLLECTION, bankAccountId) : null;

      const [accountSnap, custSnap, shiftSnap, bankSnap] = await Promise.all([
        transaction.get(accountRef),
        transaction.get(custRef),
        shiftRef ? transaction.get(shiftRef) : Promise.resolve(null),
        bankRef ? transaction.get(bankRef) : Promise.resolve(null),
      ]);

      const existingAccount = accountSnap.exists()
        ? (accountSnap.data() as CustomerCreditAccount)
        : null;
      const existingCustomer = custSnap.exists()
        ? (custSnap.data() as Customer)
        : null;

      const currentOutstanding = existingAccount
        ? Number(existingAccount.outstandingBalance || 0)
        : existingCustomer
        ? Number(existingCustomer.outstandingBalance || 0)
        : 0;

      const newOutstanding = Math.max(0, currentOutstanding - amount);
      const currentPaymentsRec = existingAccount ? Number(existingAccount.totalPaymentsReceived || 0) : 0;
      const newTotalPaymentsRec = currentPaymentsRec + amount;
      const currentSales = existingAccount ? Number(existingAccount.totalCreditSales || 0) : currentOutstanding;
      const totalCreditSales = Math.max(currentSales, newOutstanding + newTotalPaymentsRec);

      // Prepare updated CustomerCreditAccount
      const updatedAccount: CustomerCreditAccount = {
        customerId,
        customerName: existingAccount?.customerName || existingCustomer?.name || 'Customer',
        customerPhone: existingAccount?.customerPhone || existingCustomer?.phone || '',
        creditLimit: existingAccount?.creditLimit || existingCustomer?.creditLimit || 15000,
        creditPeriodDays: existingAccount?.creditPeriodDays || 30,
        totalCreditSales,
        totalPaymentsReceived: newTotalPaymentsRec,
        outstandingBalance: newOutstanding,
        isBlocked: existingAccount?.isBlocked || false,
        lastPaymentDate: dateStr.slice(0, 10),
        lastPaymentAmount: amount,
      };

      // Prepare CustomerCreditTransaction
      const resolvedFrom = fromDetails || `${updatedAccount.customerName} (${updatedAccount.customerPhone || 'Credit'})`;
      const resolvedTo = toDetails || (destinationType === 'bank_account' ? 'Bank Account' : 'Store Cash Drawer');
      const newCreditTx: CustomerCreditTransaction = {
        id: creditTxId,
        customerId,
        date: dateStr,
        type: 'payment_received',
        amount,
        balanceAfter: newOutstanding,
        receiptNumber,
        paymentMode,
        notes: notes || `Customer credit settlement via ${paymentMode.toUpperCase()}`,
        handledBy,
        fromType: 'customer',
        fromDetails: resolvedFrom,
        toType: destinationType,
        toDetails: resolvedTo,
        bankAccountId,
      };

      // Prepare CashTransaction
      const newCashTx: CashTransaction = {
        id: cashTxId,
        locationId: locationId || 'loc_main',
        date: dateStr.slice(0, 10),
        type: 'cash_in',
        category: 'customer_payment',
        amount,
        description: `Customer credit settlement from ${updatedAccount.customerName} (Ref: ${receiptNumber})`,
        handledBy,
        referenceId: receiptNumber,
        fromType: 'customer',
        fromName: resolvedFrom,
        toType: destinationType === 'bank_account' ? 'bank' : 'cash_drawer',
        toName: resolvedTo,
        toBankId: bankAccountId,
        shiftId,
      };

      // Step 2: Perform atomic writes
      // A. Write customer credit account
      transaction.set(accountRef, sanitizeFirestorePayload(updatedAccount), { merge: true });

      // B. Write customer outstanding balance
      if (existingCustomer) {
        transaction.update(custRef, {
          outstandingBalance: newOutstanding,
        });
      }

      // C. Write customer credit transaction
      const creditTxRef = doc(db, CUSTOMER_CREDIT_TXS_COLLECTION, creditTxId);
      transaction.set(creditTxRef, sanitizeFirestorePayload(newCreditTx));

      // D. Update shift expectedCashAtClose & nonSaleCashIn if cash drawer was recipient
      if (shiftRef && shiftSnap && shiftSnap.exists() && destinationType === 'cash_drawer') {
        const sData = shiftSnap.data() as PosShift;
        const nextCashIn = parseFloat((((sData as any).nonSaleCashIn || 0) + amount).toFixed(2));
        const nextExpected = parseFloat(
          ((sData.openingFloat || 0) + (sData.cashSales || 0) + nextCashIn - (sData.cashRefunds || 0) - (sData.cashExpenses || 0)).toFixed(2)
        );
        transaction.update(shiftRef, {
          nonSaleCashIn: nextCashIn,
          expectedCashAtClose: nextExpected,
        });
      }

      // E. Update bank account balance if bank was recipient
      if (bankRef && bankSnap && bankSnap.exists() && destinationType === 'bank_account') {
        const bData = bankSnap.data() as BankAccount;
        transaction.update(bankRef, {
          currentBalance: Number(bData.currentBalance || 0) + amount,
        });
      }

      // F. Write cash movement record
      const cashTxRef = doc(db, CASH_TRANSACTIONS_COLLECTION, cashTxId);
      transaction.set(cashTxRef, sanitizeFirestorePayload(newCashTx));

      return {
        remainingBalance: newOutstanding,
        creditTx: newCreditTx,
        cashTx: newCashTx,
      };
    });

    return {
      success: true,
      remainingBalance: result.remainingBalance,
      creditTx: result.creditTx,
      cashTx: result.cashTx,
    };
  } catch (err: any) {
    console.warn('[Firestore Transaction] executeAtomicCreditSettlement failed:', err);
    return {
      success: false,
      error: err?.message || 'Transaction failed',
    };
  }
}

/**
 * Atomically increments shift drawer balance using Firestore transaction
 */
export async function atomicIncrementShiftDrawer(shiftId: string, cashDelta: number): Promise<boolean> {
  try {
    const shiftRef = doc(db, SHIFTS_COLLECTION, shiftId);
    await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(shiftRef);
      if (!snap.exists()) return;
      const data = snap.data() as PosShift;
      const curExpected = Number(data.expectedCashAtClose || 0);
      transaction.update(shiftRef, {
        expectedCashAtClose: parseFloat((curExpected + cashDelta).toFixed(2)),
      });
    });
    return true;
  } catch (err) {
    console.warn('[Firestore DB] atomicIncrementShiftDrawer failed:', err);
    return false;
  }
}

/**
 * Permanently purge all transactional and sample records from Firestore collections,
 * leaving store settings, branding, locations, and superadmin account intact.
 */
export async function wipeFirestoreCollectionsExceptSettings(preserveStaffId?: string): Promise<{
  success: boolean;
  deletedCount: number;
  errors: string[];
}> {
  if (!isFirestoreActive()) {
    return { success: true, deletedCount: 0, errors: [] };
  }

  try {
    await ensureAuthReady();
    await waitForTerminalSessionReady();
  } catch {
    // Proceed cleanly; Firestore rules will report exact auth errors if missing
  }

  const collectionsToWipe = [
    FABRICS_COLLECTION,
    SALES_COLLECTION,
    SHIFTS_COLLECTION,
    DISCREPANCY_ALERTS_COLLECTION,
    BRANCH_CHATS_COLLECTION,
    CUSTOMER_CREDIT_ACCOUNTS_COLLECTION,
    CUSTOMER_CREDIT_TXS_COLLECTION,
    BANK_ACCOUNTS_COLLECTION,
    CASH_TRANSACTIONS_COLLECTION,
    CUSTOMERS_COLLECTION,
    SUPPLIERS_COLLECTION,
    REMNANTS_COLLECTION,
    TAILORING_COLLECTION,
    CHEQUES_COLLECTION,
    HAND_EXCHANGES_COLLECTION,
    WHOLESALE_COLLECTION,
    PURCHASE_ORDERS_COLLECTION,
    INWARD_PO_COLLECTION,
    GRN_COLLECTION,
    STOCK_TRANSFER_NOTES_COLLECTION,
    STOCK_TRANSFERS_COLLECTION,
    DAY_CLOSING_COLLECTION,
    RETURNS_COLLECTION,
    INTER_BRANCH_COLLECTION,
    SUPPLIER_TXS_COLLECTION,
    // ACTIVITY_LOGS_COLLECTION & auditEvents remain strictly append-only per ERP integrity rules
    STOREFRONT_SESSIONS_COLLECTION,
    RETURN_VOUCHERS_COLLECTION,
    SYSTEM_ALERTS_COLLECTION,
    'stockBalances',
    'rfqs',
    'supplierQuotations',
    'supplierInvoices',
    'storefrontOrders',
  ];

  let deletedCount = 0;
  const errors: string[] = [];

  const getServerDocs = async (colRef: ReturnType<typeof collection>) => {
    try {
      return await withTimeout(getDocsFromServer(colRef), 10000);
    } catch {
      return await withTimeout(getDocs(colRef), 10000);
    }
  };

  const deleteDocsChunked = async (
    colLabel: string,
    docsToDelete: { ref: ReturnType<typeof doc> }[]
  ) => {
    for (let i = 0; i < docsToDelete.length; i += 450) {
      const chunk = docsToDelete.slice(i, i + 450);
      const batch = writeBatch(db);
      chunk.forEach((d) => {
        batch.delete(d.ref);
      });
      try {
        await withTimeout(batch.commit(), 15000);
        deletedCount += chunk.length;
      } catch (batchErr: any) {
        const batchMsg = batchErr?.message || String(batchErr);
        const batchCode = String(batchErr?.code || '');
        const isPermDenied =
          batchCode.includes('permission-denied') ||
          batchMsg.toLowerCase().includes('permission') ||
          batchMsg.toLowerCase().includes('insufficient');

        if (chunk.length <= 1 || isPermDenied) {
          errors.push(
            isPermDenied
              ? `Error wiping ${colLabel}: Missing or insufficient permissions (publish updated firestore.rules for project "${firebaseConfig.projectId}").`
              : `Error wiping ${colLabel}: ${batchMsg}`
          );
          break;
        }

        // Fall back to per-doc delete so one restricted legacy doc does not abort the rest of the chunk
        let chunkErrors = 0;
        let firstErrMsg = batchMsg;
        for (const d of chunk) {
          try {
            await withTimeout(deleteDoc(d.ref), 8000);
            deletedCount += 1;
          } catch (docErr: any) {
            chunkErrors += 1;
            const docMsg = docErr?.message || String(docErr);
            const docCode = String(docErr?.code || '');
            if (chunkErrors === 1) {
              firstErrMsg = docMsg;
            }
            if (
              docCode.includes('permission-denied') ||
              docMsg.toLowerCase().includes('permission') ||
              docMsg.toLowerCase().includes('insufficient')
            ) {
              firstErrMsg = `Missing or insufficient permissions (publish updated firestore.rules for project "${firebaseConfig.projectId}").`;
              break;
            }
          }
        }
        if (chunkErrors > 0) {
          errors.push(`Error wiping ${colLabel}: ${firstErrMsg}`);
        }
      }
    }
  };

  for (const colName of collectionsToWipe) {
    try {
      const colRef = collection(db, colName);
      const snap = await getServerDocs(colRef);
      if (!snap.empty) {
        await deleteDocsChunked(colName, snap.docs);
      }
    } catch (err: any) {
      errors.push(`Error wiping ${colName}: ${err?.message || String(err)}`);
    }
  }

  // Purge all non-superadmin staff users (always keep usr_superadmin and active super admin)
  try {
    const staffRef = collection(db, STAFF_COLLECTION);
    const snap = await getServerDocs(staffRef);
    if (!snap.empty) {
      const staffToDelete = snap.docs.filter(
        (d) => d.id !== 'usr_superadmin' && d.id !== preserveStaffId
      );
      if (staffToDelete.length > 0) {
        await deleteDocsChunked('staff', staffToDelete);
      }
    }
  } catch (err: any) {
    errors.push(`Error cleaning staff: ${err?.message || String(err)}`);
  }

  return {
    success: errors.length === 0,
    deletedCount,
    errors,
  };
}

/**
 * Push all local application datasets to Firestore collections.
 * Ideal when migrating to a new Firestore database or initializing a fresh project.
 */
export async function pushAllLocalDataToFirestore(data: {
  storeSettings?: StoreSettings;
  fabrics?: FabricItem[];
  staffUsers?: StaffUser[];
  customers?: Customer[];
  suppliers?: Supplier[];
  sales?: SaleTransaction[];
  bankAccounts?: BankAccount[];
  posShifts?: PosShift[];
  customerCreditAccounts?: CustomerCreditAccount[];
  customerCreditTxs?: CustomerCreditTransaction[];
  tailoringOrders?: TailoringOrder[];
  cheques?: ChequeRecord[];
  wholesaleOrders?: WholesaleOrder[];
  purchaseOrders?: PurchaseOrder[];
  fabricRemnants?: FabricRemnant[];
  floatDiscrepancyAlerts?: FloatDiscrepancyAlert[];
  systemAlerts?: SystemAlertRecord[];
}): Promise<{ success: boolean; pushedCount: number; errors: string[] }> {
  // Ensure anonymous auth is active before running batch operations
  try {
    await ensureAuthReady();
    const superUser = data.staffUsers?.find((u) => u.role === 'super_admin') || data.staffUsers?.[0];
    if (superUser) {
      await syncActiveTerminalSession(superUser);
    }
  } catch (_authErr) {
    // Continue anyway
  }

  const errors: string[] = [];
  let pushedCount = 0;

  // Helper for batch writes in chunks of 400
  async function commitChunked<T extends { id?: string; customerId?: string }>(colName: string, items?: T[]) {
    if (!items || items.length === 0) return;
    const chunkSize = 400;
    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize);
      try {
        const batch = writeBatch(db);
        chunk.forEach((item) => {
          const docId = (item as any).id || (item as any).customerId;
          if (docId) {
            const docRef = doc(db, colName, docId);
            batch.set(docRef, sanitizeFirestorePayload(item), { merge: true });
          }
        });
        await withTimeout(batch.commit(), 25000);
        pushedCount += chunk.length;
      } catch (err: any) {
        const msg = err.message || String(err);
        errors.push(`${colName} (batch ${Math.floor(i / chunkSize) + 1}): ${msg}`);
      }
    }
  }

  // 1. Staff Accounts first so authenticated staff doc exists in cloud (sanitized of cleartext credentials)
  await commitChunked(STAFF_COLLECTION, data.staffUsers?.map(sanitizeStaffForCloud));
  // Re-register terminal session now that staffUsers docs are guaranteed present in Firestore
  try {
    const superUser = data.staffUsers?.find((u) => u.role === 'super_admin') || data.staffUsers?.[0];
    if (superUser) {
      await syncActiveTerminalSession(superUser);
    }
  } catch (_reAuthErr) {
    // Continue anyway
  }

  // 2. Settings (writing global_config permanently seals the database into strict RBAC)
  if (data.storeSettings) {
    try {
      const ok = await saveStoreSettingsToFirestore(data.storeSettings);
      if (ok) pushedCount++;
    } catch (err: any) {
      const msg = err.message || String(err);
      errors.push(`StoreSettings: ${msg}`);
    }
  }

  // 3. Inventory & Operations
  await commitChunked(FABRICS_COLLECTION, data.fabrics?.map(sanitizeFabricForFirestoreRule));
  await commitChunked(CUSTOMERS_COLLECTION, data.customers);
  await commitChunked(SUPPLIERS_COLLECTION, data.suppliers);
  await commitChunked(SALES_COLLECTION, data.sales);
  await commitChunked(BANK_ACCOUNTS_COLLECTION, data.bankAccounts);
  await commitChunked(SHIFTS_COLLECTION, data.posShifts);
  await commitChunked(CUSTOMER_CREDIT_ACCOUNTS_COLLECTION, data.customerCreditAccounts);
  await commitChunked(CUSTOMER_CREDIT_TXS_COLLECTION, data.customerCreditTxs);
  await commitChunked(TAILORING_COLLECTION, data.tailoringOrders);
  await commitChunked(CHEQUES_COLLECTION, data.cheques);
  await commitChunked(WHOLESALE_COLLECTION, data.wholesaleOrders);
  await commitChunked(PURCHASE_ORDERS_COLLECTION, data.purchaseOrders);
  await commitChunked(REMNANTS_COLLECTION, data.fabricRemnants);
  await commitChunked(DISCREPANCY_ALERTS_COLLECTION, data.floatDiscrepancyAlerts);
  await commitChunked(
    SYSTEM_ALERTS_COLLECTION,
    data.systemAlerts
      ?.map((a) => sanitizeSystemAlertForFirestore(a))
      .filter((a): a is SystemAlertRecord => Boolean(a))
  );

  return {
    success: errors.length === 0,
    pushedCount,
    errors,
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
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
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
  deltasByFabricId: Record<string, number>,
  locationId: string,
  fallbackFabricsById?: Record<string, FabricItem>
): Promise<boolean> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return false;
  }
  const entries = Object.entries(deltasByFabricId).filter(([, delta]) => delta !== 0);
  if (entries.length === 0) return true;

  await ensureAuthReady();

  try {
    await withTimeout(
      runTransaction(db, async (transaction) => {
        const refs = entries.map(([id]) => doc(db, FABRICS_COLLECTION, id));
        const snaps = await Promise.all(refs.map((r) => transaction.get(r)));

        snaps.forEach((snap, idx) => {
          const [fabricId, delta] = entries[idx];
          const ref = refs[idx];
          if (snap.exists()) {
            const data = snap.data() as FabricItem;
            const currentStock = Number(data.stockByLocation?.[locationId] || 0);
            const nextStock = parseFloat(Math.max(0, currentStock + delta).toFixed(2));
            transaction.update(ref, {
              [`stockByLocation.${locationId}`]: nextStock,
            });
          } else if (fallbackFabricsById?.[fabricId]) {
            transaction.set(ref, sanitizeFirestorePayload(fallbackFabricsById[fabricId]), {
              merge: true,
            });
          }
        });
      }),
      8000
    );
    return true;
  } catch (err) {
    console.warn('[Firestore Transaction] applyAtomicFabricStockDeltasToFirestore failed:', err);
    return false;
  }
}

