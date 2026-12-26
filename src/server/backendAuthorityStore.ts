import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  AuthoritativeBackend,
  isMysqlServerEnvConfigured,
  isSelfHostedDbConfigEnabled,
  resolveAuthoritativeBackendConstraint,
} from './runtimeConfig';
import { readEncryptedMysqlCredentialsDetailed } from './mysqlCredentialStore';

export interface PersistedBackendAuthority {
  authoritativeBackend: AuthoritativeBackend;
  selectedAt: string;
  updatedBy?: string;
  source: 'setup_wizard' | 'env_lock';
}

export type PersistedAuthorityReadResult =
  | { status: 'ok'; record: PersistedBackendAuthority }
  | { status: 'missing' }
  | {
      status: 'error';
      code: 'AUTHORITY_STORE_CORRUPT' | 'AUTHORITY_STORE_READ_ERROR';
      error: string;
    };

export interface SystemDatabaseResolution {
  authoritativeBackendLock: AuthoritativeBackend | null;
  persistedAuthoritativeBackend: AuthoritativeBackend | null;
  effectiveAuthoritativeBackend: AuthoritativeBackend | null;
  mysqlServerConfigured: boolean;
  firebaseConfigured: boolean;
  setupRequired: boolean;
  conflict: boolean;
  configError?: string;
  configErrorCode?: string;
}

export function getDefaultAuthorityFilePath(): string {
  return path.join(process.cwd(), 'data', 'erp-authority.json');
}

export function readPersistedBackendAuthorityDetailed(
  filePath: string = getDefaultAuthorityFilePath()
): PersistedAuthorityReadResult {
  try {
    fs.accessSync(filePath, fs.constants.F_OK);
  } catch (err: any) {
    if (err?.code === 'ENOENT') {
      return { status: 'missing' };
    }
    return {
      status: 'error',
      code: 'AUTHORITY_STORE_READ_ERROR',
      error: `AUTHORITY_STORE_READ_ERROR: Persisted backend authority store is inaccessible (${err?.code || 'IO_ERROR'}). Failing closed.`,
    };
  }

  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err: any) {
    return {
      status: 'error',
      code: 'AUTHORITY_STORE_READ_ERROR',
      error: `AUTHORITY_STORE_READ_ERROR: Failed to read persisted backend authority store (${err?.code || 'IO_ERROR'}). Failing closed.`,
    };
  }

  if (!raw || !raw.trim()) {
    return {
      status: 'error',
      code: 'AUTHORITY_STORE_CORRUPT',
      error: 'AUTHORITY_STORE_CORRUPT: Persisted backend authority store is empty. Failing closed.',
    };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      status: 'error',
      code: 'AUTHORITY_STORE_CORRUPT',
      error:
        'AUTHORITY_STORE_CORRUPT: Persisted backend authority store contains malformed JSON. Failing closed.',
    };
  }

  const backend = String(parsed?.authoritativeBackend || '').trim().toLowerCase();
  if (backend !== 'mysql' && backend !== 'firestore') {
    return {
      status: 'error',
      code: 'AUTHORITY_STORE_CORRUPT',
      error:
        'AUTHORITY_STORE_CORRUPT: Persisted backend authority value is invalid. Allowed values: "mysql" or "firestore". Failing closed.',
    };
  }

  return {
    status: 'ok',
    record: {
      authoritativeBackend: backend,
      selectedAt: String(parsed?.selectedAt || new Date().toISOString()),
      ...(parsed?.updatedBy ? { updatedBy: String(parsed.updatedBy) } : {}),
      source: parsed?.source === 'env_lock' ? 'env_lock' : 'setup_wizard',
    },
  };
}

export function readPersistedBackendAuthority(
  filePath: string = getDefaultAuthorityFilePath()
): PersistedBackendAuthority | null {
  const res = readPersistedBackendAuthorityDetailed(filePath);
  return res.status === 'ok' ? res.record : null;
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
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(cleanRecord, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
    try {
      fs.chmodSync(filePath, 0o600);
    } catch {}
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    throw err;
  }
  return cleanRecord;
}

/**
 * Resolves the single authoritative backend state from server configuration and persisted selection.
 * Fails closed on corrupt/unreadable authority or encrypted credential stores.
 * Never silently falls back to another database and never returns credentials or secrets.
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
  const envLock = resolveAuthoritativeBackendConstraint(env);
  const authorityRead = readPersistedBackendAuthorityDetailed(params.authorityFilePath);
  const persistedBackend = authorityRead.status === 'ok' ? authorityRead.record.authoritativeBackend : null;
  const allowEncryptedStoreRead =
    isSelfHostedDbConfigEnabled(env) || persistedBackend === 'mysql' || envLock.backend === 'mysql';
  const credRead = allowEncryptedStoreRead
    ? readEncryptedMysqlCredentialsDetailed({
        env,
        credentialStorePath: params.credentialStorePath,
        credentialKeyFilePath: params.credentialKeyFilePath,
        allowWithoutSelfHostedFlag: true,
      })
    : { status: 'missing' as const };
  const mysqlEncryptedStoreConfigured = credRead.status === 'ok';
  const mysqlServerConfigured = mysqlEnvConfigured || mysqlEncryptedStoreConfigured;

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
      configErrorCode: 'INVALID_AUTHORITATIVE_BACKEND',
    };
  }

  // 1. Explicit environment variable lock overrides persisted choices (stateless-safe)
  if (envLock.backend) {
    if (envLock.backend === 'mysql' && !mysqlEnvConfigured && credRead.status === 'error') {
      return {
        authoritativeBackendLock: 'mysql',
        persistedAuthoritativeBackend: persistedBackend,
        effectiveAuthoritativeBackend: null,
        mysqlServerConfigured: false,
        firebaseConfigured,
        setupRequired: false,
        conflict: false,
        configError: `${credRead.code}: ${credRead.error}`,
        configErrorCode: credRead.code,
      };
    }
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

  // 2. Fail closed if an existing authority file is corrupt or unreadable — NEVER fall through to auto-detection
  if (authorityRead.status === 'error') {
    return {
      authoritativeBackendLock: null,
      persistedAuthoritativeBackend: null,
      effectiveAuthoritativeBackend: null,
      mysqlServerConfigured,
      firebaseConfigured,
      setupRequired: false,
      conflict: false,
      configError: authorityRead.error,
      configErrorCode: authorityRead.code,
    };
  }

  // 3. Fail closed if an existing encrypted MySQL credential store cannot be read/decrypted — NEVER switch to Firestore
  if (!mysqlEnvConfigured && credRead.status === 'error') {
    return {
      authoritativeBackendLock: null,
      persistedAuthoritativeBackend: persistedBackend,
      effectiveAuthoritativeBackend: null,
      mysqlServerConfigured: false,
      firebaseConfigured,
      setupRequired: false,
      conflict: false,
      configError: `${credRead.code}: ${credRead.error}`,
      configErrorCode: credRead.code,
    };
  }

  // 4. Server-persisted setup choice enforces single authority across browser refreshes & restarts.
  //    If its underlying configuration disappeared, keep the persisted lock and FAIL CLOSED.
  if (persistedBackend === 'firestore' && !firebaseConfigured) {
    return {
      authoritativeBackendLock: null,
      persistedAuthoritativeBackend: 'firestore',
      effectiveAuthoritativeBackend: null,
      mysqlServerConfigured,
      firebaseConfigured: false,
      setupRequired: false,
      conflict: false,
      configError:
        'FIREBASE_CONFIG_MISSING: Persisted authoritative backend is locked to "firestore", but valid Firebase configuration is unavailable.',
      configErrorCode: 'FIREBASE_CONFIG_MISSING',
    };
  }
  if (persistedBackend === 'mysql' && !mysqlServerConfigured) {
    return {
      authoritativeBackendLock: null,
      persistedAuthoritativeBackend: 'mysql',
      effectiveAuthoritativeBackend: null,
      mysqlServerConfigured: false,
      firebaseConfigured,
      setupRequired: false,
      conflict: false,
      configError:
        'MYSQL_CONFIG_MISSING: Persisted authoritative backend is locked to "mysql", but server MySQL configuration or encrypted credential store is unavailable.',
      configErrorCode: 'MYSQL_CONFIG_MISSING',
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

  // 5. Auto-detection when no persisted choice exists yet:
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

  // 6. Both configured without persisted choice -> require explicit conflict resolution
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

  // 7. Neither configured -> show Database Setup Wizard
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
