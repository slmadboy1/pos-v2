import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  initializeFirestore,
  getFirestore,
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  setLogLevel,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { FabricItem, StaffUser, StoreSettings, SaleTransaction, PosShift, FloatDiscrepancyAlert, BranchChatInquiry } from '../types';

// Silence internal Firestore SDK retry and transient connection warnings so browser stays clean
setLogLevel('silent');

// Initialize Firebase App
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

// Initialize Firestore with specific database ID and robust WebChannel long-polling for iframe/proxy environments
function initFirestore() {
  const databaseId = firebaseConfig.firestoreDatabaseId || undefined;
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
      },
      databaseId
    );
  } catch (_err) {
    try {
      return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
    } catch {
      return getFirestore(app);
    }
  }
}

export const db = initFirestore();

// Collection References
const FABRICS_COLLECTION = 'fabrics';
const STAFF_COLLECTION = 'staffUsers';
const SETTINGS_COLLECTION = 'storeSettings';
const SALES_COLLECTION = 'sales';
const SHIFTS_COLLECTION = 'posShifts';
const DISCREPANCY_ALERTS_COLLECTION = 'floatDiscrepancyAlerts';
const BRANCH_CHATS_COLLECTION = 'branchChats';

// Timeout helper for graceful offline fallback (4s timeout)
function withTimeout<T>(promise: Promise<T>, timeoutMs = 4000): Promise<T> {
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
    const colRef = collection(db, FABRICS_COLLECTION);
    const snap = await withTimeout(getDocs(colRef));
    if (snap.empty) return [];
    const items: FabricItem[] = [];
    snap.forEach((docSnap) => {
      items.push(docSnap.data() as FabricItem);
    });
    return items;
  } catch {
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
    await withTimeout(setDoc(docRef, fabric, { merge: true }), 3000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Delete a fabric from Firestore
 */
export async function deleteFabricFromFirestore(id: string): Promise<boolean> {
  try {
    const docRef = doc(db, FABRICS_COLLECTION, id);
    await withTimeout(deleteDoc(docRef), 3000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Batch seed initial fabrics to Firestore
 */
export async function seedFabricsToFirestore(fabrics: FabricItem[]): Promise<boolean> {
  try {
    const batch = writeBatch(db);
    fabrics.forEach((f) => {
      const docRef = doc(db, FABRICS_COLLECTION, f.id);
      batch.set(docRef, f);
    });
    await withTimeout(batch.commit(), 5000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Fetch staff users from Firestore.
 * Returns StaffUser[] if found, [] if empty, and null if an error occurred (e.g. offline).
 */
export async function fetchStaffUsersFromFirestore(): Promise<StaffUser[] | null> {
  try {
    const colRef = collection(db, STAFF_COLLECTION);
    const snap = await withTimeout(getDocs(colRef));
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
 * Save or update a staff user in Firestore
 */
export async function saveStaffUserToFirestore(user: StaffUser): Promise<boolean> {
  try {
    const docRef = doc(db, STAFF_COLLECTION, user.id);
    await withTimeout(setDoc(docRef, user, { merge: true }), 3000);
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
      const docRef = doc(db, STAFF_COLLECTION, u.id);
      batch.set(docRef, u);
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

/**
 * Fetch store settings from Firestore DB
 */
export async function fetchStoreSettingsFromFirestore(): Promise<StoreSettings | null> {
  try {
    const docRef = doc(db, SETTINGS_COLLECTION, 'global_config');
    const snap = await withTimeout(getDoc(docRef), 4000);
    if (!snap.exists()) return null;
    return snap.data() as StoreSettings;
  } catch (err) {
    console.warn('[Firestore DB] Failed to fetch settings from DB:', err);
    return null;
  }
}

/**
 * Save store settings to Firestore DB with deep payload sanitization
 */
export async function saveStoreSettingsToFirestore(settings: StoreSettings): Promise<boolean> {
  try {
    const cleanSettings = sanitizeFirestorePayload({
      ...settings,
      lastSavedToDbAt: new Date().toISOString(),
    });
    const docRef = doc(db, SETTINGS_COLLECTION, 'global_config');
    await withTimeout(setDoc(docRef, cleanSettings, { merge: true }), 4000);
    return true;
  } catch (err) {
    console.warn('[Firestore DB] Failed to save settings to DB:', err);
    return false;
  }
}

/**
 * Subscribe to real-time store settings updates from Firestore DB
 */
export function subscribeStoreSettingsFromFirestore(
  onUpdate: (settings: StoreSettings) => void,
  onError?: (err: unknown) => void
): () => void {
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
  const start = Date.now();
  try {
    const docRef = doc(db, SETTINGS_COLLECTION, 'global_config');
    await withTimeout(getDoc(docRef), 3500);
    return { success: true, latencyMs: Date.now() - start };
  } catch (err) {
    return {
      success: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Save a sales invoice to Firestore
 */
export async function saveSaleToFirestore(sale: SaleTransaction): Promise<boolean> {
  try {
    const docRef = doc(db, SALES_COLLECTION, sale.id);
    await withTimeout(setDoc(docRef, sale), 3000);
    return true;
  } catch {
    return false;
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
  try {
    const colRef = collection(db, SHIFTS_COLLECTION);
    const unsubscribe = onSnapshot(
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
    return unsubscribe;
  } catch (err) {
    console.warn('[Firestore DB] Subscribe shifts error:', err);
    return () => {};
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
 * Subscribe to real-time float discrepancy alerts for Super Admin and Manager dashboards
 */
export function subscribeFloatDiscrepancyAlertsFromFirestore(
  onUpdate: (alerts: FloatDiscrepancyAlert[]) => void,
  onError?: (err: unknown) => void
): () => void {
  try {
    const colRef = collection(db, DISCREPANCY_ALERTS_COLLECTION);
    const unsubscribe = onSnapshot(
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
    return unsubscribe;
  } catch (err) {
    console.warn('[Firestore DB] Subscribe discrepancy alerts error:', err);
    return () => {};
  }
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

