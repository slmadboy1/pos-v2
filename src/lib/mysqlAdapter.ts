/**
 * MySQL Adapter & Communications Engine
 *
 * Exclusively active when DatabaseConfig.activeProvider === 'mysql'.
 * Ensures zero communication is dispatched to Firestore or other engines while MySQL is active.
 * Communicates with backend Express server (/api/db/mysql/*) to execute live SQL queries
 * with cryptographic terminal-session RBAC headers mirroring firestore.rules.
 */

import { DatabaseConfig } from '../types';
import { isMySqlActive, recordBlockedCrossDatabaseAttempt } from './databaseRouter';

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

const SESSION_TOKEN_STORAGE_KEY = 'textile_mysql_session_token';
let inMemorySessionToken: string | null = null;
let sessionSyncPromise: Promise<string | null> | null = null;

export function getMySqlSessionToken(): string | null {
  if (inMemorySessionToken) return inMemorySessionToken;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const saved = window.sessionStorage.getItem(SESSION_TOKEN_STORAGE_KEY);
      if (saved) {
        inMemorySessionToken = saved;
        return saved;
      }
    }
  } catch {}
  return null;
}

export function clearMySqlTerminalSession(): void {
  inMemorySessionToken = null;
  sessionSyncPromise = null;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
    }
  } catch {}
}

/**
 * Synchronize active operator's signed RBAC terminal session with the Express backend.
 * Safe to call in all modes (Firestore, MySQL, offline) and never throws.
 */
export async function syncMySqlTerminalSession(user: {
  id: string;
  username: string;
  role: string;
  assignedLocationId?: string;
}): Promise<string | null> {
  if (!user?.id || !user?.role) return null;
  const config = getSavedConfig();

  const run = async (): Promise<string | null> => {
    try {
      const res = await fetch('/api/auth/terminal-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staffId: user.id,
          username: user.username || user.id,
          role: user.role,
          assignedLocationId: user.assignedLocationId || 'all',
          config,
        }),
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return null;
      const data = await safeParseResponse(res);
      if (data.success && typeof data.token === 'string') {
        inMemorySessionToken = data.token;
        try {
          if (typeof window !== 'undefined' && window.sessionStorage) {
            window.sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, data.token);
          }
        } catch {}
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

export async function loginWithMySqlServer(params: {
  username: string;
  password?: string;
  pin?: string;
  userConfig?: Partial<DatabaseConfig>;
}): Promise<{ success: boolean; token?: string; user?: any; error?: string }> {
  const config = params.userConfig || getSavedConfig();
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: params.username,
        password: params.password,
        pin: params.pin,
        config,
      }),
      signal: AbortSignal.timeout(5000),
    });
    const data = await safeParseResponse(res);
    if (res.ok && data.success && data.token) {
      inMemorySessionToken = data.token;
      try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
          window.sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, data.token);
        }
      } catch {}
      return { success: true, token: data.token, user: data.user };
    }
    return { success: false, error: data.error || 'Server login failed.' };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Login endpoint unreachable' };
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
  const config = params.userConfig || getSavedConfig();
  try {
    const res = await fetch('/api/auth/verify-override', {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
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

function buildAuthorizedHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getMySqlSessionToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

// Retrieve saved database config helper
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
  return { host: '127.0.0.1', port: 3306, databaseName: 'textile_pos_erp', username: 'root' };
}

async function safeParseResponse(res: Response): Promise<{ success: boolean; [key: string]: any }> {
  try {
    const text = await res.text();
    if (!text || text.trim() === '') {
      return {
        success: false,
        error: `Server responded with status ${res.status} (${res.statusText || 'No Content'}) with an empty response. Remote MySQL connection timed out or was dropped.`,
      };
    }
    return JSON.parse(text);
  } catch {
    return {
      success: false,
      error: `Could not parse server response (Status: ${res.status}).`,
    };
  }
}

/**
 * Test live communication with the active MySQL instance via backend API.
 */
export async function testMySqlConnection(userConfig?: Partial<DatabaseConfig>): Promise<MySqlConnectionStatus> {
  const config = userConfig || getSavedConfig();
  const host = config.host || 'localhost';
  const port = config.port || 3306;
  const database = config.databaseName || 'textile_pos_erp';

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
 * Execute direct migration: creates all tables and inserts all data directly into MySQL database
 */
export async function executeDirectMySqlMigration(
  sql: string,
  userConfig?: Partial<DatabaseConfig>
): Promise<{ success: boolean; message: string; tables?: string[]; error?: string }> {
  const config = userConfig || getSavedConfig();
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
      body: JSON.stringify({ sql, config }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await safeParseResponse(res);
    if (res.ok && data.success) {
      return {
        success: true,
        message: data.message || `Successfully created and populated tables in MySQL!`,
        tables: data.tables,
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

  if (sessionSyncPromise) {
    try { await sessionSyncPromise; } catch {}
  }

  const config = userConfig || getSavedConfig();

  // 1. Try dispatching directly to live MySQL backend
  try {
    const res = await fetch('/api/db/mysql/mutate', {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
      body: JSON.stringify({ table, operation, data, config }),
      signal: AbortSignal.timeout(4000),
    });
    const parsed = await safeParseResponse(res);
    if (res.ok && parsed.success) {
      console.log(`[MySQL Adapter] Live mutation synced to table "${table}"`);
      return { success: true };
    }
    // If explicitly rejected by RBAC/Audit policy (401/403), do NOT buffer unauthorized mutations locally
    if (res.status === 401 || res.status === 403) {
      console.warn(`[MySQL Security Guard] Rejected "${operation}" on "${table}":`, parsed.error);
      return { success: false, error: parsed.error || 'Permission denied by MySQL security policy.' };
    }
  } catch (err) {
    console.warn(`[MySQL Adapter] Backend unavailable, buffering mutation for "${table}":`, err);
  }

  // 2. Persist into MySQL isolated local storage buffer when network/DB unreachable
  try {
    const key = `textile_mysql_buffer_${table}`;
    const existing = JSON.parse(localStorage.getItem(key) || '[]');
    existing.push({ operation, data, timestamp: new Date().toISOString() });
    localStorage.setItem(key, JSON.stringify(existing.slice(-200)));
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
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

  const config = userConfig || getSavedConfig();
  const hostLower = (config.host || '').toLowerCase();
  if (hostLower.includes('infinityfree') || hostLower.includes('epizy') || hostLower.includes('byetcluster') || hostLower.includes('rf.gd')) {
    console.warn(`[MySQL Adapter] Cannot fetch "${table}" from InfinityFree: Remote port 3306 is firewalled by free hosting.`);
    return null;
  }

  try {
    const res = await fetch('/api/db/mysql/fetch-table', {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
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
      console.info(`[MySQL Adapter] Table "${table}": MySQL server at ${config.host || '127.0.0.1'}:${config.port || 3306} is currently offline/unreachable. Retaining local cached records.`);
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

  const config = userConfig || getSavedConfig();
  try {
    const res = await fetch('/api/db/mysql/wipe-operational', {
      method: 'POST',
      headers: buildAuthorizedHeaders(),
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

