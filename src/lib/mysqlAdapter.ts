/**
 * MySQL Adapter & Communications Engine
 *
 * Exclusively active when DatabaseConfig.activeProvider === 'mysql'.
 * Ensures zero communication is dispatched to Firestore or other engines while MySQL is active.
 * Communicates with backend Express server (/api/db/mysql/*) to execute live SQL queries
 * with cryptographic terminal-session RBAC headers mirroring firestore.rules.
 */

import { DatabaseConfig } from '../types';
import {
  isFirestoreActive,
  isMySqlActive,
  recordBlockedCrossDatabaseAttempt,
  setActiveDatabaseProvider,
} from './databaseRouter';
import { isAtomicErpOnlyTable } from '../utils/mysqlSecurityPolicy';

export interface MySqlConnectionStatus {
  isConnected: boolean;
  activeDatabase: string;
  host: string;
  port: number;
  lastChecked: string;
  latencyMs: number;
  engine: string;
  error?: string;
}

export interface SystemCapabilities {
  environment: 'production' | 'development';
  selfHostedDbConfigEnabled: boolean;
  selfHostedEncryptionConfigured?: boolean;
  encryptionKeyConfigured?: boolean;
  authoritativeBackendLock: 'mysql' | 'firestore' | null;
  persistedAuthoritativeBackend?: 'mysql' | 'firestore' | null;
  effectiveAuthoritativeBackend?: 'mysql' | 'firestore' | null;
  mysqlServerConfigured: boolean;
  firebaseConfigured: boolean;
  bootstrapEnabled: boolean;
  setupRequired?: boolean;
  conflict?: boolean;
  configErrorCode?: string;
  configError?: string;
  isStaticClientDeployment?: boolean;
}

export interface SystemSetupReadiness {
  backendReachable: boolean;
  authoritativeBackendSelected: boolean;
  databaseReachable: boolean;
  databaseInitialized: boolean;
  authServiceAvailable: boolean;
  credentialWriterAvailable: boolean;
  sessionServiceAvailable: boolean;
}

export interface SystemSetupStatus {
  status:
    | 'setup_required'
    | 'fresh_install'
    | 'initialized'
    | 'partially_initialized'
    | 'backend_unavailable'
    | 'config_error';
  provider: 'mysql' | 'firestore' | null;
  bootstrapCompleted: boolean;
  readiness: SystemSetupReadiness;
  code?: string;
  message?: string;
}

/**
 * Strips sensitive MySQL passwords and URI credentials before any client storage write
 * (localStorage, IndexedDB, or storeSettings).
 */
export function sanitizeDatabaseConfigForStorage<
  T extends Partial<DatabaseConfig> | undefined | null
>(cfg: T): T {
  if (!cfg || typeof cfg !== 'object') return cfg;
  const cleanedUri =
    typeof cfg.connectionUri === 'string' && cfg.connectionUri
      ? cfg.connectionUri.replace(/:\/\/([^:@/]+):([^@/]+)@/, '://$1:***@')
      : cfg.connectionUri || '';
  return {
    ...cfg,
    password: '',
    connectionUri: cleanedUri,
  };
}

const LEGACY_SESSION_TOKEN_STORAGE_KEY = 'textile_mysql_session_token';
let inMemorySessionToken: string | null = null;
let sessionSyncPromise: Promise<string | null> | null = null;
let cachedCapabilities: SystemCapabilities | null = null;
let capabilitiesPromise: Promise<SystemCapabilities | null> | null = null;
let lastCapabilitiesError: string | null = null;

export function getLastCapabilitiesError(): string | null {
  return lastCapabilitiesError;
}

export function setInMemorySessionToken(token: string | null): void {
  inMemorySessionToken = token && token.trim() ? token.trim() : null;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return fetch(url, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSystemCapabilities(forceRefresh = false): Promise<SystemCapabilities | null> {
  if (!forceRefresh && cachedCapabilities) {
    return cachedCapabilities;
  }
  if (capabilitiesPromise) {
    return capabilitiesPromise;
  }
  if (typeof fetch !== 'function') return null;
  capabilitiesPromise = (async () => {
    const retryDelaysMs = [400, 800, 1500, 2500];
    const maxAttempts = retryDelaysMs.length + 1;
    let failureReason = 'Unable to reach /api/system/capabilities.';

    try {
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        try {
          const res = await fetchWithTimeout(
            '/api/system/capabilities',
            {
              method: 'GET',
              credentials: 'include',
              cache: 'no-store',
              headers: { Accept: 'application/json' },
            },
            10000
          );

          if (!res.ok) {
            failureReason = `Server returned HTTP ${res.status} from /api/system/capabilities.`;
            const transientStatus = res.status === 502 || res.status === 503 || res.status === 504 || res.status === 429;
            if (transientStatus && attempt < maxAttempts - 1) {
              await new Promise((r) => setTimeout(r, retryDelaysMs[attempt]));
              continue;
            }
            if (res.status === 404 || res.status === 405) {
              cachedCapabilities = {
                environment: 'production',
                selfHostedDbConfigEnabled: false,
                authoritativeBackendLock: null,
                persistedAuthoritativeBackend: null,
                effectiveAuthoritativeBackend: null,
                mysqlServerConfigured: false,
                firebaseConfigured: false,
                bootstrapEnabled: false,
                setupRequired: true,
                conflict: false,
                isStaticClientDeployment: true,
              };
              lastCapabilitiesError = null;
              return cachedCapabilities;
            }
            lastCapabilitiesError = failureReason;
            return null;
          }

          const contentType = res.headers.get('content-type') || '';
          if (contentType && !contentType.toLowerCase().includes('json')) {
            cachedCapabilities = {
              environment: 'production',
              selfHostedDbConfigEnabled: false,
              authoritativeBackendLock: null,
              persistedAuthoritativeBackend: null,
              effectiveAuthoritativeBackend: null,
              mysqlServerConfigured: false,
              firebaseConfigured: false,
              bootstrapEnabled: false,
              setupRequired: true,
              conflict: false,
              isStaticClientDeployment: true,
            };
            lastCapabilitiesError = null;
            return cachedCapabilities;
          }

          const data = await res.json();
          if (data && (data.environment === 'production' || data.environment === 'development')) {
            cachedCapabilities = data as SystemCapabilities;
            lastCapabilitiesError = null;
            return cachedCapabilities;
          }

          lastCapabilitiesError = 'Server returned an invalid database capability payload.';
          return null;
        } catch (err: any) {
          const isAbort = err?.name === 'AbortError' || err?.name === 'TimeoutError';
          failureReason = isAbort
            ? 'Timed out waiting for /api/system/capabilities while the server was starting.'
            : err?.message || 'Network error while contacting /api/system/capabilities.';
          if (attempt < maxAttempts - 1) {
            await new Promise((r) => setTimeout(r, retryDelaysMs[attempt]));
            continue;
          }
        }
      }
      lastCapabilitiesError = failureReason;
      return null;
    } finally {
      capabilitiesPromise = null;
    }
  })();
  return capabilitiesPromise;
}

export async function fetchSystemSetupStatus(): Promise<SystemSetupStatus> {
  const unavailableReadiness: SystemSetupReadiness = {
    backendReachable: false,
    authoritativeBackendSelected: false,
    databaseReachable: false,
    databaseInitialized: false,
    authServiceAvailable: false,
    credentialWriterAvailable: false,
    sessionServiceAvailable: false,
  };
  if (typeof fetch !== 'function') {
    return {
      status: 'backend_unavailable',
      provider: null,
      bootstrapCompleted: false,
      readiness: unavailableReadiness,
      code: 'AUTH_BACKEND_UNAVAILABLE',
      message: 'Authoritative backend is unreachable.',
    };
  }
  const retryDelaysMs = [500, 1200];
  let lastErrorMsg = 'Unable to verify backend setup status.';
  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    try {
      const res = await fetchWithTimeout(
        '/api/system/setup-status',
        {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        },
        12000
      );
      const data = await safeParseResponse(res);
      if (data && typeof data.status === 'string' && data.readiness) {
        return data as unknown as SystemSetupStatus;
      }
      const isTransient = res.status === 502 || res.status === 503 || res.status === 504;
      if (isTransient && attempt < retryDelaysMs.length) {
        await new Promise((r) => setTimeout(r, retryDelaysMs[attempt]));
        continue;
      }
      return {
        status: 'backend_unavailable',
        provider: null,
        bootstrapCompleted: false,
        readiness: unavailableReadiness,
        code: data?.code || 'AUTH_BACKEND_UNAVAILABLE',
        message: data?.message || data?.error || `Server returned HTTP ${res.status} during setup status check.`,
      };
    } catch (err: any) {
      lastErrorMsg = err?.message || 'Unable to verify backend setup status.';
      if (attempt < retryDelaysMs.length) {
        await new Promise((r) => setTimeout(r, retryDelaysMs[attempt]));
        continue;
      }
    }
  }
  return {
    status: 'backend_unavailable',
    provider: null,
    bootstrapCompleted: false,
    readiness: unavailableReadiness,
    code: 'AUTH_BACKEND_UNAVAILABLE',
    message: lastErrorMsg,
  };
}

export async function setupFirstSuperAdmin(params: {
  fullName: string;
  username: string;
  email?: string;
  phone?: string;
  password: string;
  confirmPassword: string;
  pin: string;
  confirmPin: string;
}): Promise<{
  success: boolean;
  committed: boolean;
  verified?: boolean;
  setupCompleted?: boolean;
  autoLogin?: boolean;
  token?: string;
  user?: any;
  rememberMe?: boolean;
  expiresAt?: number;
  idleTimeoutMs?: number | null;
  code?: string;
  diagnosticCode?: string;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      '/api/auth/setup-first-admin',
      {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(params),
      },
      25000
    );
    const data = await safeParseResponse(res);
    if (res.ok && data?.success && data?.committed && data?.verified !== false) {
      if (data.autoLogin && data.token) {
        inMemorySessionToken = String(data.token);
      }
      return {
        success: true,
        committed: true,
        verified: Boolean(data.verified ?? true),
        setupCompleted: Boolean(data.setupCompleted ?? true),
        autoLogin: Boolean(data.autoLogin),
        token: data.token,
        user: data.user,
        rememberMe: Boolean(data.rememberMe),
        expiresAt: data.expiresAt,
        idleTimeoutMs: data.idleTimeoutMs,
        code: data.code,
        message: data.message,
      };
    }
    return {
      success: false,
      committed: false,
      verified: false,
      setupCompleted: false,
      code: data?.code,
      diagnosticCode: data?.diagnosticCode,
      error:
        data?.error ||
        'Unable to create Super Admin. Your setup has not been completed. Please check the database connection and try again.',
    };
  } catch {
    return {
      success: false,
      committed: false,
      verified: false,
      setupCompleted: false,
      code: 'AUTH_BACKEND_UNAVAILABLE',
      error:
        'Unable to create Super Admin. Your setup has not been completed. Please check the database connection and try again.',
    };
  }
}

export async function activateServerBackend(params: {
  provider: 'mysql' | 'firestore';
  config?: Partial<DatabaseConfig>;
  firebaseConfig?: Record<string, any>;
  bootstrapSecret?: string;
  confirmCutover?: boolean;
}): Promise<{
  success: boolean;
  authoritativeBackend?: 'mysql' | 'firestore';
  dbExists?: boolean;
  capabilities?: SystemCapabilities;
  error?: string;
  code?: string;
}> {
  const caps = await fetchSystemCapabilities(true);
  const allowClientMysqlParams = Boolean(
    (caps?.selfHostedDbConfigEnabled || caps?.setupRequired) &&
      params.provider === 'mysql' &&
      params.config &&
      (params.config.host || params.config.databaseName || params.config.username)
  );
  const safeConfig =
    params.provider === 'mysql'
      ? allowClientMysqlParams
        ? { ...params.config, activeProvider: 'mysql' as const }
        : { activeProvider: 'mysql' as const }
      : { activeProvider: 'firestore' as const };

  const headers = buildAuthorizedHeaders();
  if (params.bootstrapSecret && params.bootstrapSecret.trim()) {
    headers['X-Erp-Bootstrap-Secret'] = params.bootstrapSecret.trim();
  }

  try {
    const res = await fetch('/api/system/activate-backend', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        provider: params.provider,
        config: safeConfig,
        ...(params.provider === 'firestore' && params.firebaseConfig
          ? { firebaseConfig: params.firebaseConfig }
          : {}),
        confirmCutover: Boolean(params.confirmCutover),
      }),
      signal: AbortSignal.timeout(20000),
    });
    const data = await safeParseResponse(res);
    if (res.ok && data.success) {
      if (data.capabilities) {
        cachedCapabilities = data.capabilities as SystemCapabilities;
      }
      if (data.authoritativeBackend === 'mysql' || data.authoritativeBackend === 'firestore') {
        setActiveDatabaseProvider(data.authoritativeBackend);
      }
      return {
        success: true,
        authoritativeBackend: data.authoritativeBackend,
        dbExists: Boolean(data.dbExists),
        capabilities: data.capabilities,
      };
    }
    return {
      success: false,
      code:
        data.code ||
        (res.status === 404 || res.status === 405 || res.status === 502 || res.status === 503 || res.status === 504
          ? 'AUTH_BACKEND_UNAVAILABLE'
          : undefined),
      error:
        data.error ||
        (res.status === 404 || res.status === 405
          ? 'Backend server is not reachable. Connect your Node/Express server (or set API_ORIGIN on Cloudflare Pages) before activating a database.'
          : 'Failed to validate and activate authoritative backend.'),
    };
  } catch (err: any) {
    return {
      success: false,
      code: 'AUTH_BACKEND_UNAVAILABLE',
      error:
        err?.message ||
        'Backend server is not reachable. No configuration changes were saved.',
    };
  }
}

// Ensure no legacy session tokens remain persisted in browser storage
try {
  if (typeof window !== 'undefined' && window.sessionStorage) {
    window.sessionStorage.removeItem(LEGACY_SESSION_TOKEN_STORAGE_KEY);
  }
} catch {}

export function getMySqlSessionToken(): string | null {
  return inMemorySessionToken;
}

export const getErpSessionToken = getMySqlSessionToken;

export function setErpSessionToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function clearMySqlTerminalSession(): void {
  inMemorySessionToken = null;
  sessionSyncPromise = null;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(LEGACY_SESSION_TOKEN_STORAGE_KEY);
    }
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      void fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        credentials: 'include',
      }).catch(() => {});
    }
  } catch {}
}

export const clearErpTerminalSession = clearMySqlTerminalSession;

/**
 * Synchronize active operator's signed RBAC terminal session with the Express backend.
 * Works for both MySQL and Firestore authoritative database modes.
 */
export async function syncMySqlTerminalSession(user: {
  id: string;
  username: string;
  role: string;
  assignedLocationId?: string;
  password?: string;
  pin?: string;
  firebaseIdToken?: string;
}): Promise<string | null> {
  if (!user?.id || (!isMySqlActive() && !isFirestoreActive())) return null;
  const config = getSafeClientDbConfig();

  const run = async (): Promise<string | null> => {
    try {
      const headers = buildAuthorizedHeaders();
      const res = await fetch('/api/auth/terminal-session', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          staffId: user.id,
          username: user.username || user.id,
          password: user.password,
          pin: user.pin,
          firebaseIdToken: user.firebaseIdToken,
          config,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      const data = await safeParseResponse(res);
      if (data.success && typeof data.token === 'string') {
        inMemorySessionToken = data.token;
        return data.token;
      }
      return null;
    } catch {
      return null;
    }
  };

  sessionSyncPromise = run();
  return sessionSyncPromise;
}

export const syncServerTerminalSession = syncMySqlTerminalSession;

export async function upsertMySqlStaffAccount(params: {
  staffUser: Record<string, any>;
  password?: string;
  pin?: string;
  userConfig?: Partial<DatabaseConfig>;
}): Promise<{ success: boolean; staffUser?: any; error?: string }> {
  const config = getSafeClientDbConfig(params.userConfig);
  try {
    const res = await fetch('/api/auth/staff-upsert', {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        staffUser: params.staffUser,
        password: params.password,
        pin: params.pin,
        config,
      }),
      signal: AbortSignal.timeout(6000),
    });
    const data = await safeParseResponse(res);
    if (res.ok && data.success) {
      return { success: true, staffUser: data.staffUser };
    }
    return { success: false, error: data.error || 'Failed to update staff account on server.' };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Staff upsert endpoint unreachable.' };
  }
}

export const upsertServerStaffAccount = upsertMySqlStaffAccount;

export async function loginWithMySqlServer(params: {
  username: string;
  password?: string;
  pin?: string;
  firebaseIdToken?: string;
  rememberMe?: boolean;
  userConfig?: Partial<DatabaseConfig>;
}): Promise<{
  success: boolean;
  token?: string;
  user?: any;
  terminalSessionSynced?: boolean;
  rememberMe?: boolean;
  expiresAt?: number;
  idleTimeoutMs?: number | null;
  error?: string;
  code?: string;
  diagnosticCode?: string;
  statusCode?: number;
}> {
  const config = getSafeClientDbConfig(params.userConfig);
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'include',
      body: JSON.stringify({
        username: params.username,
        password: params.password,
        pin: params.pin,
        firebaseIdToken: params.firebaseIdToken,
        rememberMe: params.rememberMe === true,
        config,
      }),
      signal: AbortSignal.timeout(6000),
    });
    const data = await safeParseResponse(res);
    if (res.ok && data.success && data.token) {
      inMemorySessionToken = data.token;
      return {
        success: true,
        token: data.token,
        user: data.user,
        terminalSessionSynced: Boolean(data.terminalSessionSynced),
        rememberMe: data.rememberMe === true,
        expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : undefined,
        idleTimeoutMs:
          data.idleTimeoutMs === null || typeof data.idleTimeoutMs === 'number'
            ? data.idleTimeoutMs
            : undefined,
        statusCode: res.status,
      };
    }
    const inferredDiagnostic =
      typeof data.diagnosticCode === 'string' && data.diagnosticCode.trim()
        ? data.diagnosticCode.trim()
        : res.status === 404 || res.status === 405 || res.status === 502 || res.status === 504
          ? 'AUTH_BACKEND_UNAVAILABLE'
          : undefined;
    return {
      success: false,
      error: data.error || 'Server login failed.',
      ...(typeof data.code === 'string' ? { code: data.code } : {}),
      ...(inferredDiagnostic ? { diagnosticCode: inferredDiagnostic } : {}),
      statusCode: data.statusCode || res.status,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Login endpoint unreachable',
      diagnosticCode: 'AUTH_BACKEND_UNAVAILABLE',
      statusCode: 0,
    };
  }
}

export const loginWithServerAuth = loginWithMySqlServer;

export async function refreshErpSession(userConfig?: Partial<DatabaseConfig>): Promise<{
  success: boolean;
  statusCode?: number;
  rememberMe?: boolean;
  expiresAt?: number;
  idleTimeoutMs?: number | null;
}> {
  const config = getSafeClientDbConfig(userConfig);
  try {
    const res = await fetch('/api/auth/session/refresh', {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
      credentials: 'include',
      body: JSON.stringify({ config }),
      signal: AbortSignal.timeout(5000),
    });
    const data = await safeParseResponse(res);
    if (res.ok && data.success) {
      if (typeof data.token === 'string' && data.token) {
        inMemorySessionToken = data.token;
      }
      return {
        success: true,
        statusCode: res.status,
        rememberMe: data.rememberMe === true,
        expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : undefined,
        idleTimeoutMs:
          data.idleTimeoutMs === null || typeof data.idleTimeoutMs === 'number'
            ? data.idleTimeoutMs
            : undefined,
      };
    }
    return { success: false, statusCode: res.status };
  } catch {
    return { success: false, statusCode: 0 };
  }
}

export async function requestMySqlOverrideToken(params: {
  staffIdOrUsername: string;
  pin?: string;
  password?: string;
  action: string;
  branchId: string;
  userConfig?: Partial<DatabaseConfig>;
}): Promise<{ success: boolean; overrideToken?: string; approver?: { id: string; name: string; role: string }; error?: string }> {
  const config = getSafeClientDbConfig(params.userConfig);
  try {
    const res = await fetch('/api/auth/verify-override', {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        staffIdOrUsername: params.staffIdOrUsername,
        pin: params.pin,
        password: params.password,
        action: params.action,
        branchId: params.branchId,
        config,
      }),
      signal: AbortSignal.timeout(5000),
    });
    const data = await safeParseResponse(res);
    if (res.ok && data.success && data.overrideToken) {
      return { success: true, overrideToken: data.overrideToken, approver: data.approver };
    }
    return { success: false, error: data.error || 'Override authorization failed.' };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Override endpoint unreachable' };
  }
}

export const requestServerOverrideToken = requestMySqlOverrideToken;

function buildAuthorizedHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  const token = getMySqlSessionToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

// Retrieve saved database config helper (never returns connection credentials/hosts on routine prod requests)
function getSavedConfig(): Partial<DatabaseConfig> {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem('textile_settings') : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.databaseConfig) {
        return parsed.databaseConfig;
      }
    }
  } catch {}
  return { activeProvider: isMySqlActive() ? 'mysql' : 'firestore' };
}

export function getSafeClientDbConfig(
  userConfig?: Partial<DatabaseConfig>,
  allowSelfHostedExplicit = false
): Partial<DatabaseConfig> {
  const merged = userConfig || getSavedConfig();
  const activeProvider = merged.activeProvider || (isMySqlActive() ? 'mysql' : isFirestoreActive() ? 'firestore' : 'firestore');
  const serverAllowsSelfHosted = Boolean(cachedCapabilities?.selfHostedDbConfigEnabled);
  if (!(allowSelfHostedExplicit && serverAllowsSelfHosted)) {
    return { activeProvider };
  }
  return { ...merged, activeProvider };
}

/**
 * Calls server-side scoped query endpoints (/api/erp/query/*) with role, branch, field, date, and pagination enforcement.
 */
export async function queryErpScopeFromServer<T = Record<string, any>>(
  endpoint: string,
  params?: {
    branchId?: string;
    limit?: number;
    offset?: number;
    fromDate?: string;
    toDate?: string;
    search?: string;
  }
): Promise<{ success: boolean; data?: T; error?: string }> {
  if (!isMySqlActive() && !isFirestoreActive()) {
    return { success: false, error: 'Authoritative backend required.' };
  }
  if (sessionSyncPromise) {
    try { await sessionSyncPromise; } catch {}
  }
  const config = getSafeClientDbConfig();
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
      credentials: 'include',
      body: JSON.stringify({ ...(params || {}), config }),
      signal: AbortSignal.timeout(8000),
    });
    const parsed = await safeParseResponse(res);
    if (res.ok && parsed.success) {
      return { success: true, data: parsed as T };
    }
    return { success: false, error: parsed.error || `Scoped query failed (${res.status}).` };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Scoped query endpoint unreachable.' };
  }
}

/**
 * Fetches all pages sequentially from a paginated `/api/erp/query/*` endpoint
 * (up to `maxPages`, default 25 -> 5,000 rows) so reports and ledger statements
 * do not silently truncate at the 200-row page ceiling.
 */
export async function queryAllErpPagesFromServer<TRow = Record<string, any>>(
  endpoint: string,
  opts?: {
    branchId?: string;
    fromDate?: string;
    toDate?: string;
    search?: string;
    pageSize?: number;
    maxPages?: number;
    extractRows?: (data: any) => TRow[];
  }
): Promise<{ success: boolean; rows: TRow[]; pages: any[]; firstPage?: any; error?: string }> {
  const pageSize = Math.min(Math.max(1, opts?.pageSize || 200), 200);
  const maxPages = Math.min(Math.max(1, opts?.maxPages || 25), 50);
  const extract =
    opts?.extractRows ||
    ((d: any) => (Array.isArray(d?.rows) ? d.rows : Array.isArray(d?.fabrics) ? d.fabrics : []));

  const collected: TRow[] = [];
  const pages: any[] = [];
  let offset = 0;

  for (let p = 0; p < maxPages; p++) {
    const res = await queryErpScopeFromServer<any>(endpoint, {
      branchId: opts?.branchId,
      fromDate: opts?.fromDate,
      toDate: opts?.toDate,
      search: opts?.search,
      limit: pageSize,
      offset,
    });
    if (!res.success || !res.data) {
      if (p === 0) {
        return { success: false, rows: [], pages: [], error: res.error };
      }
      break;
    }
    pages.push(res.data);
    const batch = extract(res.data);
    if (Array.isArray(batch) && batch.length > 0) {
      collected.push(...batch);
    }
    if (!res.data.hasMore || !Array.isArray(batch) || batch.length === 0) {
      break;
    }
    offset += batch.length;
  }

  return {
    success: true,
    rows: collected,
    pages,
    firstPage: pages[0],
  };
}

async function safeParseResponse(res: Response): Promise<{ success: boolean; [key: string]: any }> {
  try {
    const text = await res.text();
    const contentType = res.headers.get('content-type') || '';
    const isHtml = contentType.includes('text/html') || text.trim().startsWith('<!doctype') || text.trim().startsWith('<html');
    if (!text || text.trim() === '' || isHtml) {
      const isTransientGateway = res.status === 502 || res.status === 503 || res.status === 504;
      const isSql = isMySqlActive();
      const statusNote =
        res.status === 405
          ? 'Server responded with status 405 (Method Not Allowed - server API route not available).'
          : isHtml && isTransientGateway
          ? `Backend server returned an unavailable HTML page (HTTP ${res.status}). Wait a few seconds if the server is restarting or cold-starting, and confirm your Node/Express server is running and reachable.`
          : isHtml
          ? `Server returned HTML page instead of JSON API response (Status: ${res.status}).`
          : `Server responded with status ${res.status} (${res.statusText || 'No Content'}) with an empty response.`;
      return {
        success: false,
        statusCode: isTransientGateway ? res.status : isHtml ? 404 : res.status,
        ...(isHtml || isTransientGateway ? { code: 'AUTH_BACKEND_UNAVAILABLE' } : {}),
        error:
          isSql && !isTransientGateway
            ? `${statusNote} Remote MySQL connection timed out or was dropped.`
            : statusNote,
      };
    }
    const parsed = JSON.parse(text);
    return { ...parsed, statusCode: res.status };
  } catch {
    return {
      success: false,
      statusCode: res.status,
      error: `Could not parse server response (Status: ${res.status}).`,
    };
  }
}

/**
 * Test live communication with the active MySQL instance via backend API.
 */
export async function testMySqlConnection(userConfig?: Partial<DatabaseConfig>): Promise<MySqlConnectionStatus> {
  const caps = await fetchSystemCapabilities();
  const allowSelfHosted = Boolean(
    caps?.selfHostedDbConfigEnabled && userConfig && (userConfig.host || userConfig.databaseName)
  );
  const config = getSafeClientDbConfig(userConfig, allowSelfHosted);
  const host = config.host || 'server-managed';
  const port = config.port || 3306;
  const database = config.databaseName || 'server-managed';

  const hostLower = host.toLowerCase();
  if (hostLower.includes('infinityfree') || hostLower.includes('epizy') || hostLower.includes('byetcluster') || hostLower.includes('rf.gd')) {
    return {
      isConnected: false,
      activeDatabase: database,
      host,
      port,
      lastChecked: new Date().toLocaleTimeString(),
      latencyMs: 0,
      engine: 'InfinityFree MySQL (Firewalled)',
      error: 'InfinityFree Free Hosting blocks external connections to port 3306. Remote apps cannot connect directly. Use phpMyAdmin to import your .sql migration file.',
    };
  }

  const startTime = Date.now();

  try {
    const res = await fetch('/api/db/mysql/test', {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
      credentials: 'include',
      body: JSON.stringify(config),
      signal: AbortSignal.timeout(6000),
    });
    const latencyMs = Date.now() - startTime;
    const data = await safeParseResponse(res);

    if (res.ok && data.success) {
      return {
        isConnected: true,
        activeDatabase: database,
        host,
        port,
        lastChecked: new Date().toLocaleTimeString(),
        latencyMs,
        engine: data.version ? `MySQL ${data.version} InnoDB` : 'MySQL InnoDB (utf8mb4)',
      };
    } else {
      return {
        isConnected: false,
        activeDatabase: database,
        host,
        port,
        lastChecked: new Date().toLocaleTimeString(),
        latencyMs,
        engine: 'MySQL / MariaDB',
        error: data.error || 'Failed to connect to MySQL database',
      };
    }
  } catch (err: any) {
    const latencyMs = Date.now() - startTime;
    return {
      isConnected: false,
      activeDatabase: database,
      host,
      port,
      lastChecked: new Date().toLocaleTimeString(),
      latencyMs,
      engine: 'MySQL / MariaDB',
      error: `Could not reach MySQL backend server: ${err.message}. Ensure MySQL server is running and accessible on ${host}:${port}.`,
    };
  }
}

/**
 * Execute server-controlled versioned schema migration on the MySQL database.
 */
export async function executeDirectMySqlMigration(
  migrationVersion: string = 'latest',
  userConfig?: Partial<DatabaseConfig>
): Promise<{ success: boolean; message: string; tables?: string[]; appliedVersions?: string[]; skippedVersions?: string[]; error?: string }> {
  const caps = await fetchSystemCapabilities();
  const allowSelfHosted = Boolean(
    caps?.selfHostedDbConfigEnabled && userConfig && (userConfig.host || userConfig.databaseName)
  );
  const config = getSafeClientDbConfig(userConfig, allowSelfHosted);
  const hostLower = (config.host || '').toLowerCase();

  if (hostLower.includes('infinityfree') || hostLower.includes('epizy') || hostLower.includes('byetcluster') || hostLower.includes('rf.gd')) {
    return {
      success: false,
      message: 'InfinityFree Free Hosting strictly blocks remote TCP connections on port 3306 from external web applications.\n\nTo import your data into InfinityFree MySQL:\n1. Click "Download MySQL .SQL Dump" (or "Copy SQL") below.\n2. Open phpMyAdmin in your InfinityFree VistaPanel.\n3. Select your database "' + (config.databaseName || 'if0_43327174_royal') + '".\n4. Click "Import" and upload the file.',
      error: 'InfinityFree port 3306 external access blocked by hosting provider.',
    };
  }

  try {
    const res = await fetch('/api/db/mysql/migrate-now', {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
      credentials: 'include',
      body: JSON.stringify({ migrationVersion: migrationVersion || 'latest', config }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await safeParseResponse(res);
    if (res.ok && data.success) {
      return {
        success: true,
        message: data.message || `Successfully applied server schema migrations in MySQL!`,
        tables: data.tables,
        appliedVersions: data.appliedVersions,
        skippedVersions: data.skippedVersions,
      };
    }
    return {
      success: false,
      message: data.error || 'Direct migration failed',
      error: data.error,
    };
  } catch (err: any) {
    return {
      success: false,
      message: `Direct MySQL migration failed: ${err.message}`,
      error: err.message,
    };
  }
}

/**
 * Dispatch an SQL mutation to the active MySQL provider.
 * Enforces signed RBAC session header and guaranteed to NEVER forward mutations to Firebase.
 */
export async function dispatchMySqlMutation(
  table: string,
  operation: 'INSERT' | 'UPDATE' | 'DELETE',
  data: Record<string, any>,
  userConfig?: Partial<DatabaseConfig>
): Promise<{ success: boolean; error?: string }> {
  if (!isMySqlActive()) {
    recordBlockedCrossDatabaseAttempt('mysql');
    return {
      success: false,
      error: 'Cannot dispatch to MySQL: Active database is not MySQL.',
    };
  }

  if (isAtomicErpOnlyTable(table)) {
    return {
      success: false,
      error: `MUTATION_VIA_ATOMIC_ERP_ONLY: Direct mutations to "${table}" are forbidden. Use atomic /api/erp/* transactions.`,
    };
  }

  if (sessionSyncPromise) {
    try { await sessionSyncPromise; } catch {}
  }

  const config = getSafeClientDbConfig(userConfig);

  // 1. Try dispatching directly to live MySQL backend
  try {
    const res = await fetch('/api/db/mysql/mutate', {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
      credentials: 'include',
      body: JSON.stringify({ table, operation, data, config }),
      signal: AbortSignal.timeout(4000),
    });
    const parsed = await safeParseResponse(res);
    if (res.ok && parsed.success) {
      return { success: true };
    }
    // Online HTTP rejection (400/401/403/404/409/500): NEVER silently mask server rejection as local success
    return {
      success: false,
      error: parsed.error || `MySQL server rejected "${operation}" on "${table}" (HTTP ${res.status}).`,
    };
  } catch (err: any) {
    // Only queue into local buffer when browser is offline (for non-atomic catalog/settings updates only)
    const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (!isBrowserOffline) {
      return {
        success: false,
        error: err?.message || `MySQL backend request failed for "${table}".`,
      };
    }
    try {
      const key = `textile_mysql_buffer_${table}`;
      const existing = JSON.parse(localStorage.getItem(key) || '[]');
      existing.push({ operation, data, timestamp: new Date().toISOString() });
      localStorage.setItem(key, JSON.stringify(existing.slice(-200)));
      return { success: true };
    } catch (storageErr: any) {
      return { success: false, error: storageErr?.message || err?.message || 'Offline buffer write failed' };
    }
  }
}

/**
 * Fetch records from MySQL when MySQL is the authoritative active database.
 * Rejects if MySQL is not active to prevent cross-database leakage.
 */
export async function fetchTableFromMySql<T>(
  table: string,
  userConfig?: Partial<DatabaseConfig>
): Promise<T[] | null> {
  if (!isMySqlActive()) {
    recordBlockedCrossDatabaseAttempt('mysql');
    return null;
  }

  if (sessionSyncPromise) {
    try { await sessionSyncPromise; } catch {}
  }

  const config = getSafeClientDbConfig(userConfig);
  const hostLower = (config.host || '').toLowerCase();
  if (hostLower.includes('infinityfree') || hostLower.includes('epizy') || hostLower.includes('byetcluster') || hostLower.includes('rf.gd')) {
    console.warn(`[MySQL Adapter] Cannot fetch "${table}" from InfinityFree: Remote port 3306 is firewalled by free hosting.`);
    return null;
  }

  try {
    const res = await fetch('/api/db/mysql/fetch-table', {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
      credentials: 'include',
      body: JSON.stringify({ table, config }),
      signal: AbortSignal.timeout(6000),
    });
    const parsed = await safeParseResponse(res);
    if (res.ok && parsed.success && Array.isArray(parsed.data)) {
      return parsed.data as T[];
    }
    if (res.status === 401 || res.status === 403) {
      console.warn(`[MySQL Security Guard] Blocked read on "${table}":`, parsed.error);
      return null;
    }
    if (parsed.isUnreachable) {
      console.info(`[MySQL Adapter] Table "${table}": MySQL server at ${config.host || 'server-managed'}:${config.port || 3306} is currently offline/unreachable. Retaining local cached records.`);
      return null;
    }
  } catch (err) {
    console.info(`[MySQL Adapter] Notice: Could not reach MySQL server for table "${table}":`, err);
  }

  return null;
}

/**
 * Super Admin operational wipe when MySQL is the authoritative provider.
 * Preserves store_settings, locations, and active Super Admin account.
 */
export async function wipeMySqlOperationalTables(
  preserveStaffId?: string,
  userConfig?: Partial<DatabaseConfig>
): Promise<{ success: boolean; deletedCount: number; errors: string[] }> {
  if (!isMySqlActive()) {
    return { success: false, deletedCount: 0, errors: ['Active database is not MySQL.'] };
  }

  if (sessionSyncPromise) {
    try { await sessionSyncPromise; } catch {}
  }

  const config = getSafeClientDbConfig(userConfig);
  try {
    const res = await fetch('/api/db/mysql/wipe-operational', {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
      credentials: 'include',
      body: JSON.stringify({ preserveStaffId, config }),
      signal: AbortSignal.timeout(10000),
    });
    const data = await safeParseResponse(res);
    if (res.ok && data.success) {
      return {
        success: true,
        deletedCount: Number(data.deletedCount || 0),
        errors: [],
      };
    }
    return {
      success: false,
      deletedCount: 0,
      errors: [data.error || 'MySQL operational wipe denied or failed.'],
    };
  } catch (err: any) {
    return {
      success: false,
      deletedCount: 0,
      errors: [err?.message || 'Could not reach MySQL backend for operational wipe.'],
    };
  }
}

/**
 * Super Admin full system backup export from authoritative MySQL database.
 */
export async function exportMySqlSystemBackup(
  userConfig?: Partial<DatabaseConfig>
): Promise<{
  success: boolean;
  snapshot?: Record<string, any>;
  totalRecords: number;
  errors: string[];
}> {
  if (!isMySqlActive()) {
    return { success: false, totalRecords: 0, errors: ['Active database is not MySQL.'] };
  }
  if (sessionSyncPromise) {
    try { await sessionSyncPromise; } catch {}
  }
  const config = getSafeClientDbConfig(userConfig);
  try {
    const res = await fetch('/api/db/mysql/export-backup', {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
      credentials: 'include',
      body: JSON.stringify({ config }),
      signal: AbortSignal.timeout(45000),
    });
    const data = await safeParseResponse(res);
    if (res.ok && data.success && data.snapshot) {
      return {
        success: true,
        snapshot: data.snapshot,
        totalRecords: Number(data.totalRecords || 0),
        errors: Array.isArray(data.errors) ? data.errors : [],
      };
    }
    return {
      success: false,
      totalRecords: 0,
      errors: [data.error || 'MySQL backup export denied or failed.'],
    };
  } catch (err: any) {
    return {
      success: false,
      totalRecords: 0,
      errors: [err?.message || 'Could not reach MySQL backend for backup export.'],
    };
  }
}

/**
 * Super Admin full system backup restore into authoritative MySQL database.
 */
export async function restoreMySqlSystemBackup(
  snapshot: Record<string, any>,
  mode: 'merge' | 'replace' = 'merge',
  userConfig?: Partial<DatabaseConfig>
): Promise<{
  success: boolean;
  restoredCount: number;
  tableCounts: Record<string, number>;
  errors: string[];
}> {
  if (!isMySqlActive()) {
    return { success: false, restoredCount: 0, tableCounts: {}, errors: ['Active database is not MySQL.'] };
  }
  if (sessionSyncPromise) {
    try { await sessionSyncPromise; } catch {}
  }
  const config = getSafeClientDbConfig(userConfig);
  try {
    const res = await fetch('/api/db/mysql/restore-backup', {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
      credentials: 'include',
      body: JSON.stringify({ snapshot, mode, config }),
      signal: AbortSignal.timeout(60000),
    });
    const data = await safeParseResponse(res);
    if (res.ok && data.success) {
      return {
        success: true,
        restoredCount: Number(data.restoredCount || 0),
        tableCounts: data.tableCounts && typeof data.tableCounts === 'object' ? data.tableCounts : {},
        errors: Array.isArray(data.errors) ? data.errors : [],
      };
    }
    return {
      success: false,
      restoredCount: 0,
      tableCounts: {},
      errors: [data.error || 'MySQL backup restore denied or failed.'],
    };
  } catch (err: any) {
    return {
      success: false,
      restoredCount: 0,
      tableCounts: {},
      errors: [err?.message || 'Could not reach MySQL backend for backup restore.'],
    };
  }
}
