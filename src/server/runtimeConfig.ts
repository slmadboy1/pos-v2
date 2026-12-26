import crypto from 'crypto';

export type AuthoritativeBackend = 'mysql' | 'firestore';

export type AuthDiagnosticCode =
  | 'AUTH_CONFIG_UNAVAILABLE'
  | 'AUTH_BACKEND_UNAVAILABLE'
  | 'AUTH_DATABASE_UNAVAILABLE'
  | 'AUTH_CREDENTIAL_LOOKUP_FAILED'
  | 'AUTH_SESSION_INIT_FAILED';

const DB_CONNECTIVITY_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ECONNRESET',
  'EAI_AGAIN',
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR',
  'ER_ACCESS_DENIED_ERROR',
  'ER_BAD_DB_ERROR',
  'ER_CON_COUNT_ERROR',
  'HANDSHAKE_SSL_ERROR',
  'HANDSHAKE_NO_SSL_SUPPORT',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'SSRF_BLOCKED',
  'SSRF_DNS_PRIVATE_IP',
  'SSRF_PORT_BLOCKED',
  'UNAVAILABLE',
  'DEADLINE_EXCEEDED',
  'RESOURCE_EXHAUSTED',
]);

export function isLikelyDbConnectivityError(err: any): boolean {
  if (!err) return false;
  const code = String(err?.code || '').trim().toUpperCase();
  if (DB_CONNECTIVITY_ERROR_CODES.has(code)) return true;
  // gRPC numeric codes: 14 UNAVAILABLE, 4 DEADLINE_EXCEEDED, 7 PERMISSION_DENIED, 16 UNAUTHENTICATED
  if (code === '14' || code === '4' || code === '7' || code === '16') return true;
  const msg = String(err?.message || '').toLowerCase();
  return (
    msg.includes('econnrefused') ||
    msg.includes('etimedout') ||
    msg.includes('enotfound') ||
    msg.includes('connection lost') ||
    msg.includes('connect timeout') ||
    msg.includes('could not load the default credentials') ||
    msg.includes('permission_denied') ||
    msg.includes('deadline exceeded') ||
    msg.includes('service unavailable') ||
    msg.includes('ssl') ||
    msg.includes('access denied for user')
  );
}

export interface ProductionConfigValidationResult {
  valid: boolean;
  isProduction: boolean;
  selfHostedDbConfigEnabled: boolean;
  authoritativeBackend: AuthoritativeBackend | null;
  mysqlServerConfigured: boolean;
  firebaseConfigured: boolean;
  errors: string[];
  warnings: string[];
}

const KNOWN_PLACEHOLDER_PATTERNS = [
  'my_gemini_api_key',
  'my_app_url',
  'my_session_secret',
  'change-me',
  'changeme',
  'replace_me',
  'placeholder',
  'example_secret',
  'dev_secret',
  'test_secret',
  'secret123',
  'password',
];

export function isProductionNodeEnv(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.NODE_ENV || '').trim().toLowerCase() === 'production';
}

const SAFE_DOMAIN_ERROR_PREFIX_RE = /^[A-Z][A-Z0-9_]{2,}:/;
const INTERNAL_LEAK_RE =
  /(sql syntax|you have an error in your sql|unknown column|table ['"`]|er_[a-z_]+|econnrefused|etimedout|enotfound|errno\s+\d|\/app\/|node_modules|\.ts:\d+|\.js:\d+|\bat\s+\S+\s+\()/i;

export function sanitizeServerErrorMessage(
  err: any,
  fallback: string,
  env: Record<string, string | undefined> = process.env
): string {
  const isProd = isProductionNodeEnv(env);
  const raw = String(err?.message || '').trim();
  if (!raw) return fallback;
  if (!isProd) return raw;

  if (SAFE_DOMAIN_ERROR_PREFIX_RE.test(raw)) {
    const colonIdx = raw.indexOf(':');
    const code = raw.slice(0, colonIdx);
    const detail = raw.slice(colonIdx + 1).trim();
    if (!INTERNAL_LEAK_RE.test(detail)) {
      return raw;
    }
    return `${code}: Operation rejected or failed server verification.`;
  }

  if (INTERNAL_LEAK_RE.test(raw)) {
    return fallback;
  }

  return fallback;
}

/**
 * Self-hosted browser-configurable MySQL mode defaults strictly to DISABLED
 * unless explicitly enabled via server environment configuration (`ERP_SELF_HOSTED_DB_CONFIG=true`).
 */
export function isSelfHostedDbConfigEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return String(env.ERP_SELF_HOSTED_DB_CONFIG || '').trim().toLowerCase() === 'true';
}

export function isPlaceholderOrWeakSecret(value: string | undefined | null): boolean {
  const trimmed = String(value || '').trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  if (KNOWN_PLACEHOLDER_PATTERNS.some((p) => lower === p || lower.startsWith(`${p}_`) || lower.includes('placeholder'))) {
    return true;
  }
  // Reject repeated single-character secrets like "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  if (new Set(trimmed.split('')).size < 6) {
    return true;
  }
  return false;
}

export function resolveAuthoritativeBackendConstraint(
  env: Record<string, string | undefined> = process.env
): { backend: AuthoritativeBackend | null; error?: string } {
  const raw = String(env.ERP_AUTHORITATIVE_BACKEND || '').trim().toLowerCase();
  if (!raw) {
    return { backend: null };
  }
  if (raw === 'mysql' || raw === 'firestore') {
    return { backend: raw };
  }
  return {
    backend: null,
    error: `INVALID_AUTHORITATIVE_BACKEND: ERP_AUTHORITATIVE_BACKEND="${raw}" is invalid. Allowed values: "mysql" or "firestore".`,
  };
}

/**
 * Resolves the cryptographic HMAC signing secret for ERP terminal sessions and override tokens.
 * - Production: REQUIRES `SESSION_SECRET` (>= 32 chars, non-placeholder). Fails closed if missing.
 * - Development/Test: Uses `SESSION_SECRET` if configured, or generates an ephemeral in-memory secret
 *   (never written to `/tmp` or disk, and never usable in production).
 */
export function resolveSessionSecret(
  env: Record<string, string | undefined> = process.env
): { secret: string; source: 'env' | 'dev_ephemeral' } {
  const isProd = isProductionNodeEnv(env);
  const rawSecret = String(env.SESSION_SECRET || '').trim();

  if (isProd) {
    if (!rawSecret || rawSecret.length < 32 || isPlaceholderOrWeakSecret(rawSecret)) {
      throw new Error(
        'PRODUCTION_CONFIG_ERROR: SESSION_SECRET must be configured with at least 32 high-entropy characters in production.'
      );
    }
    return { secret: rawSecret, source: 'env' };
  }

  if (rawSecret.length >= 16 && !isPlaceholderOrWeakSecret(rawSecret)) {
    return { secret: rawSecret, source: 'env' };
  }

  // Strictly ephemeral in-memory development secret (scoped only to non-production processes)
  return {
    secret: crypto.randomBytes(32).toString('hex'),
    source: 'dev_ephemeral',
  };
}

/**
 * Development-only MySQL defaults.
 * Strictly isolated from production and refuses to execute if `NODE_ENV=production`.
 */
export function buildDevMysqlFallbackDefaults(
  env: Record<string, string | undefined> = process.env
): {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
} {
  if (isProductionNodeEnv(env)) {
    throw new Error(
      'PRODUCTION_CONFIG_ERROR: Development MySQL defaults cannot be used when NODE_ENV=production.'
    );
  }
  return {
    host: (env.MYSQL_HOST || 'textile-pos-db').trim(),
    port: Number(env.MYSQL_PORT || 3306),
    database: (env.MYSQL_DATABASE || 'textile_pos_erp').trim(),
    user: (env.MYSQL_USER || 'root').trim(),
    password: env.MYSQL_PASSWORD || '',
  };
}

export function isMysqlServerEnvConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  const host = String(env.MYSQL_HOST || '').trim();
  const user = String(env.MYSQL_USER || '').trim();
  const password = String(env.MYSQL_PASSWORD || '');
  return Boolean(host && user && password.length > 0);
}

export function validateProductionStartupConfig(
  env: Record<string, string | undefined> = process.env,
  opts?: { firebaseConfigured?: boolean }
): ProductionConfigValidationResult {
  const isProd = isProductionNodeEnv(env);
  const selfHostedDbConfigEnabled = isSelfHostedDbConfigEnabled(env);
  const backendCheck = resolveAuthoritativeBackendConstraint(env);
  const firebaseConfigured = Boolean(opts?.firebaseConfigured);
  const mysqlHost = String(env.MYSQL_HOST || '').trim();
  const mysqlUser = String(env.MYSQL_USER || '').trim();
  const mysqlPassword = String(env.MYSQL_PASSWORD || '');
  const mysqlAnySet = Boolean(mysqlHost || mysqlUser || mysqlPassword);
  const mysqlServerConfigured = isMysqlServerEnvConfigured(env);

  const errors: string[] = [];
  const warnings: string[] = [];

  if (backendCheck.error) {
    errors.push(backendCheck.error);
  }

  if (!isProd) {
    return {
      valid: errors.length === 0,
      isProduction: false,
      selfHostedDbConfigEnabled,
      authoritativeBackend: backendCheck.backend,
      mysqlServerConfigured,
      firebaseConfigured,
      errors,
      warnings,
    };
  }

  // 1. Required SESSION_SECRET in production
  try {
    resolveSessionSecret(env);
  } catch (err: any) {
    errors.push(err?.message || 'SESSION_SECRET is missing or weak in production.');
  }

  // 2. If bootstrap is explicitly enabled in production, require a strong ERP_BOOTSTRAP_SECRET
  if (String(env.ERP_BOOTSTRAP_ENABLED || '').trim().toLowerCase() === 'true') {
    const bootSecret = String(env.ERP_BOOTSTRAP_SECRET || '').trim();
    if (bootSecret.length < 16 || isPlaceholderOrWeakSecret(bootSecret)) {
      errors.push(
        'PRODUCTION_CONFIG_ERROR: ERP_BOOTSTRAP_ENABLED=true requires ERP_BOOTSTRAP_SECRET to be set with at least 16 non-placeholder characters.'
      );
    }
  }

  // 3. Partial MySQL env vars must fail closed rather than silently falling back
  if (mysqlAnySet && !mysqlServerConfigured) {
    errors.push(
      'PRODUCTION_CONFIG_ERROR: Incomplete server MySQL configuration. MYSQL_HOST, MYSQL_USER, and MYSQL_PASSWORD must all be set together.'
    );
  }

  // 4. Authoritative backend readiness in production
  if (backendCheck.backend === 'mysql' && !mysqlServerConfigured && !selfHostedDbConfigEnabled) {
    errors.push(
      'PRODUCTION_CONFIG_ERROR: ERP_AUTHORITATIVE_BACKEND=mysql requires MYSQL_HOST, MYSQL_USER, and MYSQL_PASSWORD on the server.'
    );
  } else if (backendCheck.backend === 'firestore' && !firebaseConfigured) {
    errors.push(
      'PRODUCTION_CONFIG_ERROR: ERP_AUTHORITATIVE_BACKEND=firestore requires valid Firebase project configuration.'
    );
  } else if (!backendCheck.backend && !mysqlServerConfigured && !firebaseConfigured && !selfHostedDbConfigEnabled) {
    warnings.push(
      'FIRST_RUN_SETUP_REQUIRED: Neither MySQL server credentials nor Firebase configuration is present yet. Server will boot into the Database Setup Wizard.'
    );
  }

  if (selfHostedDbConfigEnabled) {
    warnings.push(
      'ERP_SELF_HOSTED_DB_CONFIG=true is enabled: Super Admin self-hosted DB overrides are permitted.'
    );
  }
  if (String(env.MYSQL_SSL || '').trim().toLowerCase() === 'false') {
    warnings.push(
      'MYSQL_SSL=false is set in production: ensure MySQL traffic runs strictly inside a trusted encrypted private VPC/tunnel.'
    );
  }

  return {
    valid: errors.length === 0,
    isProduction: true,
    selfHostedDbConfigEnabled,
    authoritativeBackend: backendCheck.backend,
    mysqlServerConfigured,
    firebaseConfigured,
    errors,
    warnings,
  };
}
