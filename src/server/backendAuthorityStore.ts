import fs from 'fs';
import path from 'path';
import {
  AuthoritativeBackend,
  isMysqlServerEnvConfigured,
  isSelfHostedDbConfigEnabled,
  resolveAuthoritativeBackendConstraint,
} from './runtimeConfig';
import { hasPersistedEncryptedMysqlCredentials } from './mysqlCredentialStore';

export interface PersistedBackendAuthority {
  authoritativeBackend: AuthoritativeBackend;
  selectedAt: string;
  updatedBy?: string;
  source: 'setup_wizard' | 'env_lock';
}

export interface SystemDatabaseResolution {
  authoritativeBackendLock: AuthoritativeBackend | null;
  persistedAuthoritativeBackend: AuthoritativeBackend | null;
  effectiveAuthoritativeBackend: AuthoritativeBackend | null;
  mysqlServerConfigured: boolean;
  firebaseConfigured: boolean;
  setupRequired: boolean;
  conflict: boolean;
  configError?: string;
}

export function getDefaultAuthorityFilePath(): string {
  return path.join(process.cwd(), 'data', 'erp-authority.json');
}

export function readPersistedBackendAuthority(
  filePath: string = getDefaultAuthorityFilePath()
): PersistedBackendAuthority | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw || !raw.trim()) return null;
    const parsed = JSON.parse(raw);
    const backend = String(parsed?.authoritativeBackend || '').trim().toLowerCase();
    if (backend !== 'mysql' && backend !== 'firestore') {
      return null;
    }
    return {
      authoritativeBackend: backend,
      selectedAt: String(parsed?.selectedAt || new Date().toISOString()),
      ...(parsed?.updatedBy ? { updatedBy: String(parsed.updatedBy) } : {}),
      source: parsed?.source === 'env_lock' ? 'env_lock' : 'setup_wizard',
    };
  } catch {
    return null;
  }
}

export function writePersistedBackendAuthority(
  record: {
    authoritativeBackend: AuthoritativeBackend;
    updatedBy?: string;
    source?: 'setup_wizard' | 'env_lock';
  },
  filePath: string = getDefaultAuthorityFilePath()
): PersistedBackendAuthority {
  const cleanRecord: PersistedBackendAuthority = {
    authoritativeBackend: record.authoritativeBackend,
    selectedAt: new Date().toISOString(),
    ...(record.updatedBy ? { updatedBy: String(record.updatedBy) } : {}),
    source: record.source || 'setup_wizard',
  };
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(cleanRecord, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
  return cleanRecord;
}

/**
 * Resolves the single authoritative backend state from server configuration and persisted selection.
 * Never returns database credentials, passwords, hosts, or secrets.
 */
export function resolveSystemDatabaseState(params: {
  env?: Record<string, string | undefined>;
  firebaseConfigured: boolean;
  authorityFilePath?: string;
  credentialStorePath?: string;
  credentialKeyFilePath?: string;
}): SystemDatabaseResolution {
  const env = params.env || process.env;
  const firebaseConfigured = Boolean(params.firebaseConfigured);
  const mysqlEnvConfigured = isMysqlServerEnvConfigured(env);
  const mysqlEncryptedStoreConfigured =
    isSelfHostedDbConfigEnabled(env) &&
    hasPersistedEncryptedMysqlCredentials({
      env,
      credentialStorePath: params.credentialStorePath,
      credentialKeyFilePath: params.credentialKeyFilePath,
    });
  const mysqlServerConfigured = mysqlEnvConfigured || mysqlEncryptedStoreConfigured;
  const envLock = resolveAuthoritativeBackendConstraint(env);
  const persisted = readPersistedBackendAuthority(params.authorityFilePath);
  const persistedBackend = persisted?.authoritativeBackend || null;

  if (envLock.error) {
    return {
      authoritativeBackendLock: null,
      persistedAuthoritativeBackend: persistedBackend,
      effectiveAuthoritativeBackend: null,
      mysqlServerConfigured,
      firebaseConfigured,
      setupRequired: false,
      conflict: false,
      configError: envLock.error,
    };
  }

  // 1. Explicit environment variable lock overrides all client/persisted choices
  if (envLock.backend) {
    return {
      authoritativeBackendLock: envLock.backend,
      persistedAuthoritativeBackend: persistedBackend,
      effectiveAuthoritativeBackend: envLock.backend,
      mysqlServerConfigured,
      firebaseConfigured,
      setupRequired: false,
      conflict: false,
    };
  }

  // 2. Server-persisted setup choice enforces single authority across browser refreshes & restarts
  //    (unless its underlying configuration was subsequently removed/cleared, which requires re-setup)
  if (persistedBackend === 'firestore' && !firebaseConfigured) {
    return {
      authoritativeBackendLock: null,
      persistedAuthoritativeBackend: null,
      effectiveAuthoritativeBackend: null,
      mysqlServerConfigured,
      firebaseConfigured: false,
      setupRequired: true,
      conflict: false,
    };
  }
  if (persistedBackend === 'mysql' && !mysqlServerConfigured) {
    return {
      authoritativeBackendLock: null,
      persistedAuthoritativeBackend: null,
      effectiveAuthoritativeBackend: null,
      mysqlServerConfigured: false,
      firebaseConfigured,
      setupRequired: true,
      conflict: false,
    };
  }
  if (persistedBackend) {
    return {
      authoritativeBackendLock: null,
      persistedAuthoritativeBackend: persistedBackend,
      effectiveAuthoritativeBackend: persistedBackend,
      mysqlServerConfigured,
      firebaseConfigured,
      setupRequired: false,
      conflict: false,
    };
  }

  // 3. Auto-detection when no persisted choice exists yet:
  if (firebaseConfigured && !mysqlServerConfigured) {
    return {
      authoritativeBackendLock: null,
      persistedAuthoritativeBackend: null,
      effectiveAuthoritativeBackend: 'firestore',
      mysqlServerConfigured: false,
      firebaseConfigured: true,
      setupRequired: false,
      conflict: false,
    };
  }

  if (mysqlServerConfigured && !firebaseConfigured) {
    return {
      authoritativeBackendLock: null,
      persistedAuthoritativeBackend: null,
      effectiveAuthoritativeBackend: 'mysql',
      mysqlServerConfigured: true,
      firebaseConfigured: false,
      setupRequired: false,
      conflict: false,
    };
  }

  // 4. Both configured without persisted choice -> require explicit conflict resolution
  if (firebaseConfigured && mysqlServerConfigured) {
    return {
      authoritativeBackendLock: null,
      persistedAuthoritativeBackend: null,
      effectiveAuthoritativeBackend: null,
      mysqlServerConfigured: true,
      firebaseConfigured: true,
      setupRequired: false,
      conflict: true,
    };
  }

  // 5. Neither configured -> show Database Setup Wizard
  return {
    authoritativeBackendLock: null,
    persistedAuthoritativeBackend: null,
    effectiveAuthoritativeBackend: null,
    mysqlServerConfigured: false,
    firebaseConfigured: false,
    setupRequired: true,
    conflict: false,
  };
}
