/**
 * Database Authority & Routing Manager
 *
 * Strict Single-Database Protocol:
 * Enforces that the application communicates EXCLUSIVELY with the active database provider.
 * Concurrent dual-writes or simultaneous multi-database queries are strictly forbidden.
 */

export type DatabaseProvider = 'firestore' | 'mysql' | 'postgresql' | 'sqlite';

export interface DatabaseAuthorityState {
  activeProvider: DatabaseProvider;
  isFirestoreActive: boolean;
  isMySqlActive: boolean;
  isPostgreSqlActive: boolean;
  isSqliteActive: boolean;
  switchedAt: string;
  activeConnectionUri: string;
  blockedAttemptsCount: Record<DatabaseProvider, number>;
}

// Initial provider from localStorage or fallback to firestore
function getInitialProvider(): DatabaseProvider {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem('textile_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.databaseConfig?.activeProvider) {
          return parsed.databaseConfig.activeProvider;
        }
      }
    } catch {
      // fallback
    }
  }
  return 'firestore';
}

let currentProvider: DatabaseProvider = getInitialProvider();
const blockedAttempts: Record<DatabaseProvider, number> = {
  firestore: 0,
  mysql: 0,
  postgresql: 0,
  sqlite: 0,
};

type Listener = (provider: DatabaseProvider) => void;
const listeners: Set<Listener> = new Set();

/**
 * Set the single authoritative database provider.
 * Automatically halts traffic to all other database providers.
 */
export function setActiveDatabaseProvider(provider: DatabaseProvider): void {
  if (currentProvider !== provider) {
    const oldProvider = currentProvider;
    currentProvider = provider;
    console.info(
      `[Database Isolation Protocol] Active database authority switched from ${oldProvider.toUpperCase()} to ${provider.toUpperCase()}. All communications with other databases are strictly disabled.`
    );
    listeners.forEach((fn) => {
      try {
        fn(provider);
      } catch (err) {
        console.error('[Database Router] Listener error:', err);
      }
    });
  }
}

/**
 * Returns current authoritative database provider
 */
export function getActiveDatabaseProvider(): DatabaseProvider {
  return currentProvider;
}

/**
 * Check if Google Cloud Firestore is the sole active database
 */
export function isFirestoreActive(): boolean {
  return currentProvider === 'firestore';
}

/**
 * Check if MySQL is the sole active database
 */
export function isMySqlActive(): boolean {
  return currentProvider === 'mysql';
}

/**
 * Check if PostgreSQL is the sole active database
 */
export function isPostgreSqlActive(): boolean {
  return currentProvider === 'postgresql';
}

/**
 * Check if SQLite is the sole active database
 */
export function isSqliteActive(): boolean {
  return currentProvider === 'sqlite';
}

let testProductionModeOverride: boolean | null = null;

/**
 * Allows Vitest suites to explicitly exercise production fail-closed checks
 * without mutating Vite/Node globals.
 */
export function setProductionModeOverrideForTest(flag: boolean | null): void {
  testProductionModeOverride = flag;
}

export function isProductionEnvironment(): boolean {
  if (testProductionModeOverride !== null) {
    return testProductionModeOverride;
  }
  const viteEnv = (import.meta as any)?.env;
  const nodeEnv = typeof process !== 'undefined' ? process.env?.NODE_ENV : undefined;
  if (nodeEnv === 'production') return true;
  if (viteEnv?.PROD === true && viteEnv?.MODE !== 'test' && nodeEnv !== 'test') {
    return true;
  }
  return false;
}

export function hasAuthoritativeBackendConfigured(): boolean {
  return isMySqlActive() || isFirestoreActive();
}

/**
 * Record a blocked write or read attempt to an inactive database provider
 */
export function recordBlockedCrossDatabaseAttempt(targetProvider: DatabaseProvider): void {
  blockedAttempts[targetProvider] = (blockedAttempts[targetProvider] || 0) + 1;
  console.warn(
    `[Database Isolation Guard] Blocked communication with ${targetProvider.toUpperCase()}. Active database authority is strictly ${currentProvider.toUpperCase()}.`
  );
}

/**
 * Subscribe to database authority switch events
 */
export function onDatabaseAuthorityChange(callback: Listener): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

let activeFirebaseMeta: { projectId?: string; firestoreDatabaseId?: string } = {};

export function setFirebaseAuthorityMetadata(meta: {
  projectId?: string;
  firestoreDatabaseId?: string;
}): void {
  activeFirebaseMeta = {
    projectId: meta.projectId ? String(meta.projectId).trim() : undefined,
    firestoreDatabaseId: meta.firestoreDatabaseId
      ? String(meta.firestoreDatabaseId).trim()
      : undefined,
  };
}

/**
 * Get comprehensive isolation state for UI status badges and diagnostics
 */
export function getDatabaseAuthorityReport(): DatabaseAuthorityState {
  const projId = activeFirebaseMeta.projectId || 'unconfigured';
  const rawDb = activeFirebaseMeta.firestoreDatabaseId;
  const firestoreId = rawDb && rawDb !== '(default)' ? `${projId}/databases/${rawDb}` : `${projId}/(default)`;
  return {
    activeProvider: currentProvider,
    isFirestoreActive: currentProvider === 'firestore',
    isMySqlActive: currentProvider === 'mysql',
    isPostgreSqlActive: currentProvider === 'postgresql',
    isSqliteActive: currentProvider === 'sqlite',
    switchedAt: new Date().toISOString(),
    activeConnectionUri:
      currentProvider === 'firestore'
        ? `firestore://cloud.google.com/project/${firestoreId}`
        : `${currentProvider}://server-managed:${currentProvider === 'mysql' ? 3306 : currentProvider === 'postgresql' ? 5432 : 0}`,
    blockedAttemptsCount: { ...blockedAttempts },
  };
}
