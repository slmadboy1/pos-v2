import fs from 'fs';
import path from 'path';
import { App, deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { Auth, DecodedIdToken, getAuth } from 'firebase-admin/auth';
import { Firestore, getFirestore } from 'firebase-admin/firestore';

export interface FirebaseAppletConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  measurementId?: string;
  firestoreDatabaseId?: string;
}

export interface SanitizedFirebaseAppletConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
  firestoreDatabaseId: string;
}

let cachedApp: App | null = null;
let cachedFirestore: Firestore | null = null;
let cachedAuth: Auth | null = null;
let cachedProjectKey: string | null = null;
const deletingApps = new WeakSet<App>();

function isPlaceholderFirebaseValue(val: string): boolean {
  const lower = val.trim().toLowerCase();
  if (!lower) return true;
  return (
    lower === 'remixed-project-id' ||
    lower === 'remixed-firestore-database-id' ||
    lower.includes('placeholder') ||
    lower.includes('your-project') ||
    lower.includes('your_api_key') ||
    lower === 'your-api-key' ||
    lower === 'my-firebase-project-id'
  );
}

export function validateFirebaseConfigPayload(raw: unknown): {
  valid: boolean;
  config?: SanitizedFirebaseAppletConfig;
  error?: string;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'Firebase configuration must be a valid JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const projectId = String(obj.projectId || '').trim();
  const apiKey = String(obj.apiKey || '').trim();
  const authDomain = String(obj.authDomain || '').trim();
  const appId = String(obj.appId || '').trim();
  const storageBucket = String(obj.storageBucket || '').trim();
  const messagingSenderId = String(obj.messagingSenderId || '').trim();
  const measurementId = String(obj.measurementId || '').trim();
  const rawDbId = String(obj.firestoreDatabaseId || '(default)').trim() || '(default)';

  if (!projectId || isPlaceholderFirebaseValue(projectId)) {
    return { valid: false, error: 'Valid Firebase "projectId" is required.' };
  }
  if (!/^[a-z][a-z0-9-]{3,62}$/.test(projectId)) {
    return {
      valid: false,
      error: 'Invalid Firebase "projectId" format (must match lowercase project slug).',
    };
  }
  if (!apiKey || apiKey.length < 10 || isPlaceholderFirebaseValue(apiKey)) {
    return { valid: false, error: 'Valid Firebase "apiKey" is required.' };
  }
  if (!authDomain || !authDomain.includes('.') || isPlaceholderFirebaseValue(authDomain)) {
    return { valid: false, error: 'Valid Firebase "authDomain" is required.' };
  }
  if (!appId || !appId.includes(':') || isPlaceholderFirebaseValue(appId)) {
    return { valid: false, error: 'Valid Firebase "appId" is required.' };
  }

  return {
    valid: true,
    config: {
      apiKey,
      authDomain,
      projectId,
      storageBucket,
      messagingSenderId,
      appId,
      ...(measurementId ? { measurementId } : {}),
      firestoreDatabaseId: rawDbId,
    },
  };
}

export function resetFirebaseAdminCache(): void {
  const prevApp = cachedApp;
  cachedApp = null;
  cachedFirestore = null;
  cachedAuth = null;
  cachedProjectKey = null;
  if (prevApp) {
    deletingApps.add(prevApp);
    try {
      void deleteApp(prevApp).catch(() => {});
    } catch {}
  }
}

export function readFirebaseAppletConfig(
  configPath: string = path.join(process.cwd(), 'firebase-applet-config.json'),
  env: Record<string, string | undefined> = process.env
): FirebaseAppletConfig {
  try {
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    }
  } catch {
    return {};
  }

  const rawEnvConfig = String(env.FIREBASE_APPLET_CONFIG_JSON || '').trim();
  if (rawEnvConfig) {
    try {
      const parsed = JSON.parse(rawEnvConfig);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  return {};
}

export function getFirebaseProjectConfig(
  configPath?: string,
  env: Record<string, string | undefined> = process.env
): {
  configured: boolean;
  projectId?: string;
  databaseId?: string;
  reason?: string;
} {
  const cfg = readFirebaseAppletConfig(configPath, env);
  const projectId = String(cfg.projectId || '').trim();
  const apiKey = String(cfg.apiKey || '').trim();
  if (
    !projectId ||
    isPlaceholderFirebaseValue(projectId) ||
    !/^[a-z][a-z0-9-]{3,62}$/.test(projectId)
  ) {
    return {
      configured: false,
      reason:
        'Firebase project configuration in firebase-applet-config.json or FIREBASE_APPLET_CONFIG_JSON is missing or invalid.',
    };
  }
  if (!apiKey || apiKey.length < 10 || isPlaceholderFirebaseValue(apiKey)) {
    return {
      configured: false,
      reason:
        'Firebase apiKey in firebase-applet-config.json or FIREBASE_APPLET_CONFIG_JSON is missing or a placeholder.',
    };
  }
  const rawDbId = String(cfg.firestoreDatabaseId || '').trim();
  const databaseId = rawDbId && rawDbId !== '(default)' ? rawDbId : undefined;
  return { configured: true, projectId, databaseId };
}

export function getAdminApp(): App {
  const info = getFirebaseProjectConfig();
  if (!info.configured || !info.projectId) {
    resetFirebaseAdminCache();
    throw new Error(info.reason || 'Firebase Admin SDK cannot initialize without valid firebase-applet-config.json.');
  }
  const nextKey = `${info.projectId}:${info.databaseId || '(default)'}`;
  if (cachedApp && cachedProjectKey === nextKey) {
    return cachedApp;
  }
  if (cachedApp && cachedProjectKey !== nextKey) {
    resetFirebaseAdminCache();
  }
  const matchingExisting = getApps().find(
    (a) => !deletingApps.has(a) && a.options?.projectId === info.projectId
  );
  cachedApp =
    matchingExisting ||
    (getApps().length === 0
      ? initializeApp({ projectId: info.projectId })
      : initializeApp({ projectId: info.projectId }, `erp-admin-${info.projectId}-${Date.now()}`));
  cachedProjectKey = nextKey;
  return cachedApp;
}

export function getAdminFirestore(): Firestore {
  const info = getFirebaseProjectConfig();
  if (!info.configured || !info.projectId) {
    resetFirebaseAdminCache();
    throw new Error(info.reason || 'Firebase configuration is missing.');
  }
  const nextKey = `${info.projectId}:${info.databaseId || '(default)'}`;
  if (cachedFirestore && cachedProjectKey === nextKey) {
    return cachedFirestore;
  }
  const app = getAdminApp();
  cachedFirestore = info.databaseId ? getFirestore(app, info.databaseId) : getFirestore(app);
  return cachedFirestore;
}

export function getAdminAuth(): Auth {
  const app = getAdminApp();
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(app);
  return cachedAuth;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<DecodedIdToken | null> {
  const clean = String(idToken || '').trim();
  if (!clean) return null;
  try {
    const auth = getAdminAuth();
    return await auth.verifyIdToken(clean);
  } catch {
    return null;
  }
}

export async function withFirestoreTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 10000,
  label = 'Firestore operation timed out.'
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => {
          const err = new Error(label) as Error & { code?: string };
          err.code = 'FIRESTORE_TIMEOUT';
          reject(err);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Verifies real server-side Admin SDK / ADC connectivity against a candidate Firebase config
 * using a short-lived isolated Admin App so firebase-applet-config.json is never modified on disk
 * before connectivity succeeds.
 */
export async function verifyFirebaseCandidateConnectivity(
  candidate: { projectId: string; firestoreDatabaseId?: string },
  timeoutMs = 10000
): Promise<{ ok: boolean; code?: string; error?: string }> {
  const projectId = String(candidate.projectId || '').trim();
  const rawDbId = String(candidate.firestoreDatabaseId || '').trim();
  const databaseId = rawDbId && rawDbId !== '(default)' ? rawDbId : undefined;
  const probeApp = initializeApp(
    { projectId },
    `erp-probe-${projectId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  try {
    const probeDb = databaseId ? getFirestore(probeApp, databaseId) : getFirestore(probeApp);
    await withFirestoreTimeout(
      probeDb.collection('systemSecurity').doc('bootstrapState').get(),
      timeoutMs,
      'Timed out while verifying Firestore connectivity from the server.'
    );
    return { ok: true };
  } catch (fsErr: any) {
    if (fsErr?.code === 'FIRESTORE_TIMEOUT') {
      return {
        ok: false,
        code: 'AUTH_DATABASE_UNAVAILABLE',
        error: 'Timed out connecting to Cloud Firestore from the server. Verify network access, project ID, and database ID.',
      };
    }
    const isPerm = isFirestoreAdminPermissionError(fsErr);
    return {
      ok: false,
      code: isPerm ? 'FIRESTORE_ADMIN_IAM_REQUIRED' : 'AUTH_DATABASE_UNAVAILABLE',
      error: isPerm
        ? 'Backend Firestore access requires Cloud IAM permission (roles/datastore.user) on the runtime service account.'
        : 'Backend could not connect to Cloud Firestore. Verify your Firebase project ID, database ID, and server credentials.',
    };
  } finally {
    deletingApps.add(probeApp);
    try {
      await deleteApp(probeApp);
    } catch {}
  }
}

export function isFirestoreAdminPermissionError(err: any): boolean {
  if (!err) return false;
  const code = err?.code;
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === 7 ||
    code === 'permission-denied' ||
    msg.includes('permission_denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('could not load the default credentials') ||
    msg.includes('caller does not have permission')
  );
}
