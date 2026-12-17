import crypto from 'crypto';
import { hashSecretScrypt, normalizeAssignedBranch, verifySecretAgainstStoredHash, verifyServerBootstrapSecret } from './erpAuth';

export interface FirestoreDocSnapLike {
  exists: boolean;
  id: string;
  data(): Record<string, any> | undefined;
}

export interface FirestoreCollectionSnapLike {
  empty: boolean;
  docs: FirestoreDocSnapLike[];
}

export interface FirestoreDocRefLike {
  id: string;
  path?: string;
  get(): Promise<FirestoreDocSnapLike>;
}

export interface FirestoreCollectionRefLike {
  doc(id: string): FirestoreDocRefLike;
  limit(n: number): { get(): Promise<FirestoreCollectionSnapLike> };
  where(field: string, op: any, value: any): {
    limit?(n: number): { get(): Promise<FirestoreCollectionSnapLike> };
    get(): Promise<FirestoreCollectionSnapLike>;
  };
  get(): Promise<FirestoreCollectionSnapLike>;
}

export interface FirestoreTransactionLike {
  get(ref: FirestoreDocRefLike): Promise<FirestoreDocSnapLike>;
  set(ref: FirestoreDocRefLike, data: Record<string, any>, options?: { merge?: boolean }): any;
  update?(ref: FirestoreDocRefLike, data: Record<string, any>): any;
  delete(ref: FirestoreDocRefLike): any;
}

export interface FirestoreAdminLike {
  collection(name: string): FirestoreCollectionRefLike;
  doc(pathStr: string): FirestoreDocRefLike;
  runTransaction<T>(fn: (tx: FirestoreTransactionLike) => Promise<T>): Promise<T>;
}

export interface FirebaseAdminAuthLike {
  verifyIdToken(token: string): Promise<{ uid: string; [key: string]: any }>;
}

export interface VerifiedFirestoreStaff {
  id: string;
  username: string;
  name: string;
  role: string;
  assignedLocationId: string;
  active: boolean;
  sessionVersion: number;
}

const SAFE_DOC_ID_RE = /^[a-zA-Z0-9_.\-:]+$/;

export function isValidFirestoreDocId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    id.length <= 256 &&
    SAFE_DOC_ID_RE.test(id) &&
    !id.includes('..')
  );
}

export function sanitizeFirestoreAdminData<T = Record<string, any>>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeFirestoreAdminData(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v === undefined) continue;
      out[k] = sanitizeFirestoreAdminData(v);
    }
    return out as T;
  }
  return value;
}

export function stripSecretFieldsFromStaff(user: Record<string, any>): Record<string, any> {
  const sanitized = { ...user };
  delete sanitized.password;
  delete sanitized.pin;
  delete sanitized.passwordHash;
  delete sanitized.pinHash;
  delete sanitized.credentialSalt;
  return sanitizeFirestoreAdminData(sanitized);
}

export async function isFirestoreBootstrapMode(
  db: FirestoreAdminLike,
  opts?: { providedSecret?: string | null; env?: Record<string, string | undefined> }
): Promise<boolean> {
  const secretCheck = verifyServerBootstrapSecret({
    providedSecret: opts?.providedSecret,
    env: opts?.env,
  });
  if (!secretCheck.valid) {
    return false;
  }
  const [sealSnap, settingsSnap, staffSnap, salesSnap, auditSnap] = await Promise.all([
    db.collection('systemSecurity').doc('bootstrapState').get(),
    db.collection('storeSettings').doc('global_config').get(),
    db.collection('staffUsers').limit(1).get(),
    db.collection('sales').limit(1).get(),
    db.collection('auditEvents').limit(1).get(),
  ]);
  if (sealSnap.exists && sealSnap.data()?.completed === true) {
    return false;
  }
  if (settingsSnap.exists || !staffSnap.empty || !salesSnap.empty || !auditSnap.empty) {
    return false;
  }
  return true;
}

export async function sealFirestoreBootstrapState(
  db: FirestoreAdminLike,
  bootstrapAdminId: string
): Promise<void> {
  const ref = db.collection('systemSecurity').doc('bootstrapState');
  await db.runTransaction(async (tx) => {
    tx.set(ref, {
      completed: true,
      completedAt: new Date().toISOString(),
      bootstrapAdminId,
    });
  });
}

export async function resolveFirestoreLiveStaff(
  db: FirestoreAdminLike,
  staffId: string
): Promise<VerifiedFirestoreStaff | null> {
  if (!isValidFirestoreDocId(staffId)) return null;
  const snap = await db.collection('staffUsers').doc(staffId).get();
  if (!snap.exists) return null;
  const data = snap.data() || {};
  if (data.active === false || data.active === 0) return null;
  return {
    id: String(data.id || snap.id),
    username: String(data.username || snap.id),
    name: String(data.name || data.username || snap.id),
    role: String(data.role || 'staff'),
    assignedLocationId: normalizeAssignedBranch(String(data.role || 'staff'), data.assignedLocationId),
    active: true,
    sessionVersion: Number(data.sessionVersion ?? 1) || 1,
  };
}

/**
 * Atomically bumps `sessionVersion` in Firestore `staffUsers/{staffId}` on logout
 * so any stolen Bearer token or captured cookie is revoked across all instances.
 */
export async function revokeFirestoreStaffSessions(
  db: FirestoreAdminLike,
  staffId: string
): Promise<{ revoked: boolean; nextSessionVersion?: number }> {
  if (!isValidFirestoreDocId(staffId)) {
    return { revoked: false };
  }
  const ref = db.collection('staffUsers').doc(staffId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      return { revoked: false };
    }
    const prev = Number(snap.data()?.sessionVersion ?? 1) || 1;
    const next = prev + 1;
    tx.set(ref, { sessionVersion: next, lastLogoutAt: new Date().toISOString() }, { merge: true });
    return { revoked: true, nextSessionVersion: next };
  });
}

export async function verifyFirestoreStaffCredential(params: {
  db: FirestoreAdminLike;
  usernameOrId: string;
  password?: string;
  pin?: string;
}): Promise<{ ok: boolean; user?: VerifiedFirestoreStaff; error?: string }> {
  const { db, usernameOrId, password, pin } = params;
  if (typeof usernameOrId !== 'string' || !usernameOrId.trim()) {
    return { ok: false, error: 'Username or staff ID is required.' };
  }
  const needle = usernameOrId.trim().toLowerCase();

  let matchedUserDoc: { id: string; data: Record<string, any> } | null = null;
  if (isValidFirestoreDocId(usernameOrId.trim())) {
    const directSnap = await db.collection('staffUsers').doc(usernameOrId.trim()).get();
    if (directSnap.exists) {
      matchedUserDoc = { id: directSnap.id, data: directSnap.data() || {} };
    }
  }

  if (!matchedUserDoc) {
    const allStaffSnap = await db.collection('staffUsers').get();
    for (const d of allStaffSnap.docs) {
      const data = d.data() || {};
      const uname = String(data.username || '').trim().toLowerCase();
      const uid = String(data.id || d.id).trim().toLowerCase();
      if (uname === needle || uid === needle) {
        matchedUserDoc = { id: d.id, data };
        break;
      }
    }
  }

  if (!matchedUserDoc) {
    return { ok: false, error: 'Staff user not found.' };
  }
  if (matchedUserDoc.data.active === false || matchedUserDoc.data.active === 0) {
    return { ok: false, error: 'Staff account is deactivated.' };
  }

  const credSnap = await db.collection('staffCredentialsPrivate').doc(matchedUserDoc.id).get();
  const priv = credSnap.exists ? credSnap.data() || {} : null;

  const storedPwdHash = priv?.passwordHash || matchedUserDoc.data.passwordHash;
  const storedPinHash = priv?.pinHash || matchedUserDoc.data.pinHash;
  const salt = priv?.credentialSalt || matchedUserDoc.data.credentialSalt || null;

  let verified = false;
  if (typeof password === 'string' && password.length > 0 && storedPwdHash) {
    verified = verifySecretAgainstStoredHash(password, storedPwdHash, salt);
  }
  if (!verified && typeof pin === 'string' && pin.length > 0 && storedPinHash) {
    verified = verifySecretAgainstStoredHash(pin, storedPinHash, salt);
  }
  // Allow cross-entry when client passes single secret field as both password & pin
  if (!verified && typeof password === 'string' && password.length > 0 && storedPinHash) {
    verified = verifySecretAgainstStoredHash(password, storedPinHash, salt);
  }
  if (!verified && typeof pin === 'string' && pin.length > 0 && storedPwdHash) {
    verified = verifySecretAgainstStoredHash(pin, storedPwdHash, salt);
  }

  if (!verified) {
    return { ok: false, error: 'Invalid credentials.' };
  }

  return {
    ok: true,
    user: {
      id: String(matchedUserDoc.data.id || matchedUserDoc.id),
      username: String(matchedUserDoc.data.username || matchedUserDoc.id),
      name: String(matchedUserDoc.data.name || matchedUserDoc.data.username || matchedUserDoc.id),
      role: String(matchedUserDoc.data.role || 'staff'),
      assignedLocationId: normalizeAssignedBranch(String(matchedUserDoc.data.role || 'staff'), matchedUserDoc.data.assignedLocationId),
      active: true,
      sessionVersion: Number(matchedUserDoc.data.sessionVersion ?? 1) || 1,
    },
  };
}

export async function syncFirestoreTerminalSessionDoc(params: {
  db: FirestoreAdminLike;
  adminAuth: FirebaseAdminAuthLike;
  firebaseIdToken: string;
  user: {
    id: string;
    username: string;
    role: string;
    assignedLocationId?: string;
    sessionVersion?: number;
  };
}): Promise<{ synced: boolean; uid?: string; error?: string }> {
  const { db, adminAuth, firebaseIdToken, user } = params;
  const cleanToken = String(firebaseIdToken || '').trim();
  if (!cleanToken) {
    return { synced: false, error: 'Missing Firebase ID token.' };
  }
  let decodedUid = '';
  try {
    const decoded = await adminAuth.verifyIdToken(cleanToken);
    decodedUid = String(decoded?.uid || '').trim();
  } catch (err: any) {
    return { synced: false, error: err?.message || 'Invalid Firebase ID token.' };
  }
  if (!isValidFirestoreDocId(decodedUid)) {
    return { synced: false, error: 'Verified Firebase UID is invalid.' };
  }

  const ref = db.collection('terminalSessions').doc(decodedUid);
  await db.runTransaction(async (tx) => {
    tx.set(
      ref,
      {
        uid: decodedUid,
        staffId: user.id,
        username: user.username,
        role: user.role,
        assignedLocationId: normalizeAssignedBranch(user.role, user.assignedLocationId),
        sessionVersion: Number(user.sessionVersion ?? 1) || 1,
        updatedAt: new Date().toISOString(),
        serverIssued: true,
      },
      { merge: true }
    );
  });

  return { synced: true, uid: decodedUid };
}

export async function upsertFirestoreStaffWithCredentials(params: {
  db: FirestoreAdminLike;
  staffUser: Record<string, any>;
  password?: string;
  pin?: string;
  invalidateSessions?: boolean;
  sealBootstrap?: boolean;
}): Promise<Record<string, any>> {
  const { db, staffUser, password, pin, invalidateSessions, sealBootstrap } = params;
  const staffId = String(staffUser?.id || '').trim();
  if (!isValidFirestoreDocId(staffId)) {
    throw new Error('Invalid staffUser.id for Firestore staff upsert.');
  }
  let cleanStaff: Record<string, any> = {
    ...stripSecretFieldsFromStaff(staffUser),
    id: staffId,
  };

  await db.runTransaction(async (tx) => {
    const staffRef = db.collection('staffUsers').doc(staffId);
    const privRef = db.collection('staffCredentialsPrivate').doc(staffId);
    const [existingStaffSnap, existingPrivSnap] = await Promise.all([
      tx.get(staffRef),
      tx.get(privRef),
    ]);
    const existingStaff = existingStaffSnap.exists ? existingStaffSnap.data() || {} : null;
    const existingPriv = existingPrivSnap.exists ? existingPrivSnap.data() || {} : {};

    const hasPwd = typeof password === 'string' && password.length > 0;
    const hasPin = typeof pin === 'string' && pin.length > 0;
    const prevVersion = Number(existingStaff?.sessionVersion ?? 1) || 1;
    const prevActive = existingStaff ? existingStaff.active !== false && existingStaff.active !== 0 : true;
    const nextActive = cleanStaff.active !== false;
    const securityChanged = Boolean(
      invalidateSessions ||
        (existingStaff &&
          (hasPwd ||
            hasPin ||
            existingStaff.role !== cleanStaff.role ||
            normalizeAssignedBranch(existingStaff.role, existingStaff.assignedLocationId) !==
              normalizeAssignedBranch(cleanStaff.role, cleanStaff.assignedLocationId) ||
            prevActive !== nextActive))
    );
    const nextSessionVersion = securityChanged
      ? prevVersion + 1
      : existingStaff
      ? prevVersion
      : Number(cleanStaff.sessionVersion ?? 1) || 1;

    cleanStaff = {
      ...cleanStaff,
      sessionVersion: nextSessionVersion,
    };

    tx.set(staffRef, cleanStaff, { merge: true });

    if (hasPwd || hasPin || !existingPrivSnap.exists) {
      const salt = existingPriv.credentialSalt || crypto.randomBytes(16).toString('hex');
      const nextPwdHash = hasPwd
        ? hashSecretScrypt(password!, salt).hash
        : existingPriv.passwordHash || undefined;
      const nextPinHash = hasPin
        ? hashSecretScrypt(pin!, salt).hash
        : existingPriv.pinHash || undefined;

      const privDoc: Record<string, any> = sanitizeFirestoreAdminData({
        staffId,
        username: String(cleanStaff['username'] || staffUser?.username || ''),
        credentialSalt: salt,
        passwordHash: nextPwdHash,
        pinHash: nextPinHash,
        updatedAt: new Date().toISOString(),
      });
      tx.set(privRef, privDoc, { merge: true });
    }

    if (sealBootstrap) {
      const sealRef = db.collection('systemSecurity').doc('bootstrapState');
      tx.set(sealRef, {
        completed: true,
        completedAt: new Date().toISOString(),
        bootstrapAdminId: staffId,
      });
    }
  });

  return cleanStaff;
}
