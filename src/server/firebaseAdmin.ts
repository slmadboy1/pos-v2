import fs from 'fs';
import path from 'path';
import { App, getApps, initializeApp } from 'firebase-admin/app';
import { Auth, DecodedIdToken, getAuth } from 'firebase-admin/auth';
import { Firestore, getFirestore } from 'firebase-admin/firestore';

export interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

let cachedApp: App | null = null;
let cachedFirestore: Firestore | null = null;
let cachedAuth: Auth | null = null;

export function readFirebaseAppletConfig(): FirebaseAppletConfig {
  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return {};
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getFirebaseProjectConfig(): {
  configured: boolean;
  projectId?: string;
  databaseId?: string;
  reason?: string;
} {
  const cfg = readFirebaseAppletConfig();
  const projectId = String(cfg.projectId || process.env.GOOGLE_CLOUD_PROJECT || '').trim();
  if (!projectId || projectId === 'remixed-project-id' || projectId.includes('placeholder')) {
    return {
      configured: false,
      reason: 'Firebase projectId in firebase-applet-config.json is missing or a placeholder.',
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
