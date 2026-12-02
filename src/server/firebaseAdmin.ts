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
  if (prevApp) {
    try {
      void deleteApp(prevApp).catch(() => {});
    } catch {}
  }
}

export function readFirebaseAppletConfig(
  configPath: string = path.join(process.cwd(), 'firebase-applet-config.json')
): FirebaseAppletConfig {
  try {
    if (!fs.existsSync(configPath)) return {};
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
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
  const cfg = readFirebaseAppletConfig(configPath);
  const envProjectId = configPath ? '' : String(env.GOOGLE_CLOUD_PROJECT || '').trim();
  const projectId = String(cfg.projectId || envProjectId || '').trim();
  if (!projectId || isPlaceholderFirebaseValue(projectId)) {
    return {
      configured: false,
      reason: 'Firebase project configuration is missing or contains placeholder values.',
    };
  }
  // If config came from firebase-applet-config.json, verify apiKey is also populated when present
  if (cfg.projectId && cfg.apiKey !== undefined && isPlaceholderFirebaseValue(String(cfg.apiKey))) {
    return {
      configured: false,
      reason: 'Firebase apiKey in firebase-applet-config.json is missing or a placeholder.',
    };
  }
  const rawDbId = String(cfg.firestoreDatabaseId || '').trim();
  const databaseId = rawDbId && rawDbId !== '(default)' ? rawDbId : undefined;
  return { configured: true, projectId, databaseId };
}

export function getAdminApp(): App {
  if (cachedApp) return cachedApp;
  const info = getFirebaseProjectConfig();
  if (!info.configured || !info.projectId) {
    throw new Error(info.reason || 'Firebase Admin SDK cannot initialize without projectId.');
  }
  const existing = getApps();
  cachedApp = existing.length > 0 ? existing[0] : initializeApp({ projectId: info.projectId });
  return cachedApp;
}

export function getAdminFirestore(): Firestore {
  if (cachedFirestore) return cachedFirestore;
  const app = getAdminApp();
  const info = getFirebaseProjectConfig();
  cachedFirestore = info.databaseId ? getFirestore(app, info.databaseId) : getFirestore(app);
  return cachedFirestore;
}

export function getAdminAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(getAdminApp());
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
