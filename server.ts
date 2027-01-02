import 'dotenv/config';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import crypto from 'crypto';
import mysql from 'mysql2/promise';
import {
  authorizeMySqlOperation,
  isValidSqlIdentifier,
  normalizeMysqlTableName,
  OPERATIONAL_WIPE_MYSQL_TABLES,
  sanitizeStaffRecordForRead,
  VALID_STAFF_ROLES,
  MySqlAuthContext,
} from './src/utils/mysqlSecurityPolicy';
import {
  cookieCsrfProtection,
  ErpSessionUser,
  extractErpSessionFromRequest,
  isMySqlBootstrapEligible,
  issueSessionTokenForUser,
  resolveMySqlLiveStaff,
  sealMySqlBootstrapState,
  setSessionCookie,
  toMySqlAuthContext,
  upsertMySqlStaffWithCredentials,
  verifyMySqlStaffCredential,
  verifyServerBootstrapSecret,
} from './src/server/erpAuth';
import { registerErpServerRoutes } from './src/server/erpRoutes';
import {
  getAdminAuth,
  getAdminFirestore,
  getFirebaseProjectConfig,
  isFirestoreAdminPermissionError,
} from './src/server/firebaseAdmin';
import {
  isFirestoreBootstrapMode,
  resolveFirestoreLiveStaff,
  sealFirestoreBootstrapState,
  syncFirestoreTerminalSessionDoc,
  upsertFirestoreStaffWithCredentials,
  verifyFirestoreStaffCredential,
} from './src/server/firestoreAuth';
import {
  exportAllFirestoreAdmin,
  pushMigrationToFirestoreAdmin,
  wipeOperationalFirestoreAdmin,
} from './src/server/firestoreErpEngine';
import {
  buildServerOwnedMysqlConfig,
  isRestrictedHostTextAndPort,
  openPinnedMySqlConnection,
  resolveAndValidateMySqlDestination,
  ServerOwnedMysqlConfig,
} from './src/server/mysqlSecurityTransport';
import {
  applyServerMysqlMigrations,
  resolveMigrationPlan,
} from './src/server/mysqlMigrations';
import {
  createApiRateLimiter,
  parseTrustProxySetting,
} from './src/server/rateLimiter';
import {
  isMysqlServerEnvConfigured,
  isProductionNodeEnv,
  resolveAuthoritativeBackendConstraint,
  resolveSessionSecret,
  sanitizeServerErrorMessage,
  validateProductionStartupConfig,
} from './src/server/runtimeConfig';
import {
  readPersistedBackendAuthority,
  readPersistedBackendAuthorityDetailed,
  resolveSystemDatabaseState,
} from './src/server/backendAuthorityStore';
import {
  hasPersistedEncryptedMysqlCredentials,
  readEncryptedMysqlCredentialsDetailed,
} from './src/server/mysqlCredentialStore';
import { registerSystemProvisioningRoutes } from './src/server/systemProvisioningRoutes';
import {
  sanitizeFabricForPublicCatalog,
  sanitizeStoreSettingsForPublic,
} from './src/server/saleSecurityEngine';
import { insertActivityLogAppendOnlySql } from './src/server/mysqlDomainWrites';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProd = isProductionNodeEnv();

// Configure Express trust proxy explicitly (disabled unless TRUST_PROXY is set)
const trustProxyPolicy = parseTrustProxySetting();
if (trustProxyPolicy.enabled) {
  if (trustProxyPolicy.trustedProxyIps.size > 0) {
    app.set('trust proxy', Array.from(trustProxyPolicy.trustedProxyIps));
  } else {
    app.set('trust proxy', trustProxyPolicy.hops || 1);
  }
} else {
  app.set('trust proxy', false);
}

// -------------------------------------------------------------
// Cryptographic Terminal Session Secret (Fail-closed in production; ephemeral in dev or first-run setup)
// -------------------------------------------------------------
let SESSION_SIGNING_SECRET = '';
try {
  SESSION_SIGNING_SECRET = resolveSessionSecret().secret;
} catch (err: any) {
  const authorityCheck = readPersistedBackendAuthorityDetailed();
  const credCheck = readEncryptedMysqlCredentialsDetailed({ env: process.env });
  const isFirstRun =
    authorityCheck.status === 'missing' &&
    credCheck.status === 'missing' &&
    !getFirebaseProjectConfig().configured &&
    !isMysqlServerEnvConfigured(process.env) &&
    !hasPersistedEncryptedMysqlCredentials({ env: process.env });
  if (isFirstRun || !isProd) {
    console.warn(
      '[Textile POS Server] NOTICE: SESSION_SECRET is not set in environment. Using ephemeral session secret for setup. For persistent sessions across restarts, set SESSION_SECRET (>= 32 chars) in your platform settings.'
    );
    SESSION_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');
  } else {
    console.error('[Textile POS Server] FATAL PRODUCTION CONFIGURATION ERROR:', err?.message || err);
    process.exit(1);
  }
}

function extractRequestSession(req: express.Request): ErpSessionUser | null {
  return extractErpSessionFromRequest(req, SESSION_SIGNING_SECRET);
}

function enforceBackendExclusivity(
  res: express.Response,
  requestedProvider: unknown
): 'mysql' | 'firestore' | null {
  const raw =
    typeof requestedProvider === 'string' && requestedProvider.trim().length > 0
      ? requestedProvider.trim().toLowerCase()
      : undefined;
  if (raw !== undefined && raw !== 'mysql' && raw !== 'firestore') {
    res.status(400).json({
      success: false,
      code: 'UNSUPPORTED_AUTHORITATIVE_PROVIDER',
      error: `Database provider "${raw}" cannot run live backend operations. Only "mysql" or "firestore" is supported exclusively.`,
    });
    return null;
  }
  const state = resolveSystemDatabaseState({
    firebaseConfigured: getFirebaseProjectConfig().configured,
  });
  if (state.configError) {
    res.status(503).json({
      success: false,
      code: 'PRODUCTION_CONFIG_ERROR',
      error: state.configError,
    });
    return null;
  }
  const enforcedBackend = state.authoritativeBackendLock || state.persistedAuthoritativeBackend;
  if (enforcedBackend) {
    if (raw && raw !== enforcedBackend) {
      res.status(409).json({
        success: false,
        code: 'AUTHORITATIVE_BACKEND_MISMATCH',
        error: `Server authoritative backend is set to "${enforcedBackend}". Requests targeting "${raw}" are rejected to prevent dual-backend writes.`,
      });
      return null;
    }
    return enforcedBackend;
  }
  if (state.conflict) {
    res.status(409).json({
      success: false,
      code: 'AUTHORITATIVE_BACKEND_CONFLICT',
      error: 'Both Firebase and MySQL are configured. Complete authoritative backend selection in the Database Setup Wizard first.',
    });
    return null;
  }
  if (state.setupRequired || !state.effectiveAuthoritativeBackend) {
    res.status(503).json({
      success: false,
      code: 'DATABASE_SETUP_REQUIRED',
      error: 'No authoritative database backend is configured yet. Complete initial setup in the Database Setup Wizard.',
    });
    return null;
  }
  if (raw && raw !== state.effectiveAuthoritativeBackend) {
    res.status(409).json({
      success: false,
      code: 'AUTHORITATIVE_BACKEND_MISMATCH',
      error: `Server authoritative backend is auto-detected as "${state.effectiveAuthoritativeBackend}". Requests targeting "${raw}" are rejected to prevent dual-backend writes.`,
    });
    return null;
  }
  return state.effectiveAuthoritativeBackend;
}

function extractBootstrapSecret(req: express.Request): string {
  const hdr = req.headers['x-erp-bootstrap-secret'];
  const headerVal = Array.isArray(hdr) ? hdr[0] : hdr;
  const bodyVal = req.body?.bootstrapSecret;
  return String(headerVal || bodyVal || '').trim();
}

interface ResolvedMySqlAuth extends MySqlAuthContext {
  name?: string;
  sessionVersion?: number;
  authErrorStatus?: number;
  authErrorCode?: string;
  authErrorReason?: string;
}

/**
 * Re-resolves staff identity directly against MySQL `staff_users` and enforces:
 * - account exists
 * - active === true
 * - live role & branch from DB
 * - sessionVersion matches token
 * Bootstrap mode requires BOTH explicit server secret AND an uninitialized, unsealed DB.
 */
async function resolveMySqlAuthContext(
  conn: mysql.Connection | null,
  reqSession: ErpSessionUser | null,
  providedBootstrapSecret?: string
): Promise<ResolvedMySqlAuth> {
  if (!conn) {
    return { authenticated: false, role: 'guest', isBootstrapMode: false };
  }

  if (reqSession && reqSession.staffId) {
    try {
      const liveCheck = await resolveMySqlLiveStaff(conn, reqSession.staffId, reqSession);
      if (liveCheck.ok && liveCheck.user) {
        return {
          authenticated: true,
          staffId: liveCheck.user.id,
          name: liveCheck.user.name,
          role: liveCheck.user.role,
          assignedLocationId: liveCheck.user.assignedLocationId,
          sessionVersion: liveCheck.user.sessionVersion,
          isBootstrapMode: false,
        };
      }
      return {
        authenticated: false,
        role: 'guest',
        isBootstrapMode: false,
        authErrorStatus: liveCheck.statusCode || 403,
        authErrorCode: liveCheck.code || 'ACCOUNT_INVALID_OR_DEACTIVATED',
        authErrorReason: liveCheck.error || 'Staff account deactivated or session revoked.',
      };
    } catch (err: any) {
      if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_DB_ERROR') {
        return { authenticated: false, role: 'guest', isBootstrapMode: false };
      }
    }
  }

  if (providedBootstrapSecret) {
    const secretCheck = verifyServerBootstrapSecret({ providedSecret: providedBootstrapSecret });
    if (secretCheck.valid) {
      const eligibleCheck = await isMySqlBootstrapEligible(conn);
      if (eligibleCheck.eligible) {
        return {
          authenticated: true,
          role: 'super_admin',
          staffId: 'usr_superadmin',
          isBootstrapMode: true,
        };
      }
      return {
        authenticated: false,
        role: 'guest',
        isBootstrapMode: false,
        authErrorStatus: 403,
        authErrorCode: 'BOOTSTRAP_SEALED',
        authErrorReason: eligibleCheck.reason || 'Initial bootstrap is already sealed.',
      };
    }
    return {
      authenticated: false,
      role: 'guest',
      isBootstrapMode: false,
      authErrorStatus: 403,
      authErrorCode: 'BOOTSTRAP_FORBIDDEN',
      authErrorReason: secretCheck.reason || 'Invalid or disabled bootstrap secret.',
    };
  }

  return { authenticated: false, role: 'guest', isBootstrapMode: false };
}

// Security: Disable x-powered-by header
app.disable('x-powered-by');

// Security: Set strict HTTP security headers for all requests
app.use((_req, res, next) => {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https:; frame-src 'self'; object-src 'none'; base-uri 'self';"
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('X-Download-Options', 'noopen');
  next();
});

// JSON body parser with bounded payload limits
app.use(express.json({ limit: '25mb' }));

// CSRF protection on cookie-authenticated mutating API calls
app.use('/api', cookieCsrfProtection);

// -------------------------------------------------------------
// Rate Limiting Firewall (Shared Redis when REDIS_URL is set, Memory fallback)
// -------------------------------------------------------------
const apiRateLimiter = createApiRateLimiter({
  maxRequests: 60,
  windowMs: 60 * 1000,
});

// -------------------------------------------------------------
// Server-Owned MySQL Config, Strict TLS & SSRF / DNS Pinning Helpers
// -------------------------------------------------------------
function resolveMysqlConfigForRequest(
  bodyConfig: any,
  opts?: { authRole?: string; isBootstrap?: boolean }
) {
  const persisted = readPersistedBackendAuthority()?.authoritativeBackend;
  const envLock = resolveAuthoritativeBackendConstraint().backend;
  return buildServerOwnedMysqlConfig({
    bodyConfig,
    authRole: opts?.authRole,
    isBootstrap: opts?.isBootstrap,
    allowEncryptedStoreRead: persisted === 'mysql' || envLock === 'mysql',
  });
}

function getMysqlConfig(
  bodyConfig: any,
  opts?: { authRole?: string; isBootstrap?: boolean }
): ServerOwnedMysqlConfig {
  const res = resolveMysqlConfigForRequest(bodyConfig, opts);
  if (res.allowed && res.config) {
    return res.config;
  }
  const err = new Error(res.error || 'MySQL configuration blocked by security policy.') as Error & {
    code?: string;
    statusCode?: number;
  };
  err.code = res.code || 'CLIENT_MYSQL_CONFIG_FORBIDDEN';
  err.statusCode = res.statusCode || 403;
  throw err;
}

function isPrivateOrRestrictedHost(host: string, port: number): string | null {
  return isRestrictedHostTextAndPort(host, port);
}

function formatMySqlError(err: any, config: any): string {
  if (err?.code === 'SSRF_BLOCKED' || err?.code === 'SSRF_DNS_PRIVATE_IP' || err?.code === 'SSRF_PORT_BLOCKED') {
    return err.message;
  }
  if (err?.code === 'EAI_AGAIN' || err?.code === 'ENOTFOUND' || err?.code === 'SSRF_DNS_RESOLUTION_FAILED') {
    return isProd
      ? 'Database hostname resolution failed. Contact an administrator.'
      : `Cannot resolve host "${config?.host || 'database'}". The hostname does not exist on the public internet or DNS lookup timed out.`;
  }
  if (err?.code === 'ETIMEDOUT') {
    return isProd
      ? 'Database connection timed out. Contact an administrator.'
      : `Connection to ${config?.host}:${config?.port} timed out after 5 seconds. The host may be behind a firewall blocking port ${config?.port}, or external remote MySQL access is disabled.`;
  }
  if (err?.code === 'ECONNREFUSED') {
    return isProd
      ? 'Database connection was refused. Contact an administrator.'
      : `Connection refused at ${config?.host}:${config?.port}. Ensure your MySQL server (mysqld/MariaDB) is running and accessible on this port.`;
  }
  if (err?.code === 'ER_ACCESS_DENIED_ERROR') {
    return isProd
      ? 'Database authentication failed. Verify server credentials.'
      : `Access denied for user "${config?.user}". Please verify credentials.`;
  }
  if (err?.code === 'ER_DBACCESS_DENIED_ERROR') {
    return isProd
      ? 'Database access denied. Verify server database permissions.'
      : `Access denied for user "${config?.user}" to database "${config?.database}". Verify database permissions.`;
  }
  if (isProd) {
    return sanitizeServerErrorMessage(err, 'A database error occurred. Contact an administrator if this persists.');
  }
  return err?.message || 'MySQL database error occurred';
}

function sanitizePublicSettingsRow(row: Record<string, any>): Record<string, any> {
  return sanitizeStoreSettingsForPublic(row);
}

// Sanitized public storefront catalog projection (strips costPrice, wholesalePrice, supplierId, margins, branch stock)
app.get('/api/public/catalog', apiRateLimiter, async (_req, res) => {
  const state = resolveSystemDatabaseState({
    firebaseConfigured: getFirebaseProjectConfig().configured,
  });
  if (state.effectiveAuthoritativeBackend === 'firestore') {
    try {
      const fsDb = getAdminFirestore();
      const snap = await fsDb.collection('fabrics').get();
      const items = snap.docs.map((d) =>
        sanitizeFabricForPublicCatalog({ id: d.id, ...(d.data() || {}) })
      );
      return res.json({ success: true, data: items });
    } catch (err: any) {
      if (isFirestoreAdminPermissionError(err)) {
        return res.status(503).json({ success: false, data: [], error: 'Catalog temporarily unavailable.' });
      }
      return res.status(500).json({ success: false, data: [], error: 'Failed to load public catalog.' });
    }
  }
  const cfgCheck = resolveMysqlConfigForRequest(undefined, {});
  if (!cfgCheck.allowed || !cfgCheck.config) {
    return res.json({ success: true, data: [] });
  }
  let conn: mysql.Connection | null = null;
  try {
    conn = await openPinnedMySqlConnection(cfgCheck.config);
    const [rows]: any = await conn.query('SELECT * FROM `fabrics` LIMIT 1000');
    await conn.end();
    conn = null;
    const sanitized = (Array.isArray(rows) ? rows : []).map((raw: any) => {
      const copy = { ...raw };
      for (const k of Object.keys(copy)) {
        if (typeof copy[k] === 'string' && (copy[k].startsWith('{') || copy[k].startsWith('['))) {
          try { copy[k] = JSON.parse(copy[k]); } catch {}
        }
      }
      return sanitizeFabricForPublicCatalog(copy);
    });
    return res.json({ success: true, data: sanitized });
  } catch (err: any) {
    if (conn) try { await conn.end(); } catch {}
    if (err?.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({
        success: false,
        code: 'SCHEMA_TABLE_MISSING',
        data: [],
        error: 'Public catalog table is missing; failing closed instead of returning empty data.',
      });
    }
    return res.status(500).json({ success: false, data: [], error: 'Failed to load public catalog.' });
  }
});

// Sanitized public storefront settings + branch showroom directory (never exposes credentials/internal config)
app.get('/api/public/settings', apiRateLimiter, async (_req, res) => {
  const state = resolveSystemDatabaseState({
    firebaseConfigured: getFirebaseProjectConfig().configured,
  });
  if (state.effectiveAuthoritativeBackend === 'firestore') {
    try {
      const fsDb = getAdminFirestore();
      const pubSnap = await fsDb.collection('storeSettings').doc('public_config').get();
      const brandSnap = await fsDb.collection('storeSettings').doc('branding_assets').get();
      const raw: Record<string, any> = {
        ...(pubSnap.exists ? (pubSnap.data() || {}) : {}),
        ...(brandSnap.exists ? (brandSnap.data() || {}) : {}),
      };
      const locSnap = await fsDb.collection('locations').get();
      const locations = locSnap.docs.map((d) => {
        const l = d.data() || {};
        return { id: d.id, name: l.name, code: l.code, type: l.type, address: l.address, phone: l.phone };
      });
      return res.json({
        success: true,
        settings: sanitizeStoreSettingsForPublic(raw),
        locations,
      });
    } catch (err: any) {
      if (isFirestoreAdminPermissionError(err)) {
        return res.status(503).json({ success: false, settings: null, error: 'Store settings temporarily unavailable.' });
      }
      return res.status(500).json({ success: false, settings: null, error: 'Failed to load public settings.' });
    }
  }
  const cfgCheck = resolveMysqlConfigForRequest(undefined, {});
  if (!cfgCheck.allowed || !cfgCheck.config) {
    return res.json({ success: true, settings: null, locations: [] });
  }
  let conn: mysql.Connection | null = null;
  try {
    conn = await openPinnedMySqlConnection(cfgCheck.config);
    const [rows]: any = await conn.query(
      'SELECT * FROM `store_settings` WHERE `id` IN (?, ?) LIMIT 2',
      ['global_config', 'store_main']
    );
    const picked =
      (Array.isArray(rows) ? rows.find((r: any) => r?.id === 'global_config') : null) ||
      (Array.isArray(rows) ? rows[0] : null) ||
      null;
    let merged: Record<string, any> = {};
    if (picked) {
      let settingsJson = picked.settingsJson;
      if (typeof settingsJson === 'string') {
        try { settingsJson = JSON.parse(settingsJson); } catch { settingsJson = {}; }
      }
      let featureModules = picked.featureModules;
      if (typeof featureModules === 'string') {
        try { featureModules = JSON.parse(featureModules); } catch { featureModules = undefined; }
      }
      merged = {
        ...(settingsJson && typeof settingsJson === 'object' ? settingsJson : {}),
        ...(featureModules && typeof featureModules === 'object' ? { featureModules } : {}),
      };
    }
    let locations: Array<Record<string, any>> = [];
    try {
      const [locRows]: any = await conn.query(
        'SELECT `id`, `name`, `code`, `type`, `address`, `phone` FROM `locations` LIMIT 100'
      );
      locations = Array.isArray(locRows) ? locRows : [];
    } catch (locErr: any) {
      if (locErr?.code !== 'ER_NO_SUCH_TABLE') throw locErr;
    }
    await conn.end();
    conn = null;
    return res.json({
      success: true,
      settings: sanitizeStoreSettingsForPublic(merged),
      locations,
    });
  } catch (err: any) {
    if (conn) try { await conn.end(); } catch {}
    if (err?.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({
        success: false,
        code: 'SCHEMA_TABLE_MISSING',
        settings: null,
        error: 'Store settings table is missing.',
      });
    }
    return res.status(500).json({ success: false, settings: null, error: 'Failed to load public settings.' });
  }
});

// Public Web Storefront express order submission (server-authoritative pricing & forced pending status)
app.post('/api/public/storefront-order', apiRateLimiter, async (req, res) => {
  const body = req.body || {};
  const customerName = String(body.customerName || '').trim().slice(0, 120);
  const customerPhone = String(body.customerPhone || '').trim().slice(0, 40);
  const customerEmail = String(body.customerEmail || '').trim().slice(0, 120);
  const deliveryAddress = String(body.deliveryAddress || '').trim().slice(0, 400);
  const branchId = String(body.branchId || 'loc_main').trim().slice(0, 64);
  const paymentMethod = ['cash_on_delivery', 'upi', 'card'].includes(String(body.paymentMethod))
    ? String(body.paymentMethod)
    : 'cash_on_delivery';
  const rawItems = Array.isArray(body.items) ? body.items.slice(0, 50) : [];

  if (!customerName || !customerPhone || rawItems.length === 0) {
    return res.status(400).json({
      success: false,
      error: 'Customer name, phone number, and at least one item are required.',
    });
  }

  const orderId = `sfo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const orderNumber = `WEB-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 90)}`;
  const createdAt = new Date().toISOString();

  const state = resolveSystemDatabaseState({
    firebaseConfigured: getFirebaseProjectConfig().configured,
  });

  if (state.effectiveAuthoritativeBackend === 'firestore') {
    try {
      const fsDb = getAdminFirestore();
      const verifiedItems: Array<Record<string, any>> = [];
      let grandTotal = 0;
      for (const line of rawItems) {
        const fabId = String(line?.fabricId || line?.fabric?.id || '').trim();
        const qty = Number(line?.quantity);
        if (!fabId || !Number.isFinite(qty) || qty <= 0) continue;
        const fabSnap = await fsDb.collection('fabrics').doc(fabId).get();
        if (!fabSnap.exists) {
          return res.status(404).json({ success: false, error: `Product not found: ${fabId}` });
        }
        const fab = fabSnap.data() || {};
        const unitPrice = Number(
          fab.offerPrice && Number(fab.offerPrice) > 0 ? fab.offerPrice : fab.retailPrice || 0
        );
        const lineTotal = Math.round((unitPrice * qty + Number.EPSILON) * 100) / 100;
        grandTotal = Math.round((grandTotal + lineTotal + Number.EPSILON) * 100) / 100;
        verifiedItems.push({
          fabricId: fabId,
          fabricName: fab.name || 'Fabric',
          fabricCode: fab.code || '',
          quantity: qty,
          unitPrice,
          lineTotal,
        });
      }
      if (verifiedItems.length === 0) {
        return res.status(400).json({ success: false, error: 'No valid order items provided.' });
      }
      const orderRecord = {
        id: orderId,
        orderNumber,
        locationId: branchId,
        customerName,
        customerPhone,
        customerEmail,
        deliveryAddress,
        paymentMethod,
        status: 'pending',
        grandTotal,
        items: verifiedItems,
        createdAt,
      };
      await fsDb.collection('storefrontOrders').doc(orderId).set(orderRecord);
      return res.json({ success: true, order: orderRecord });
    } catch {
      return res.status(500).json({ success: false, error: 'Failed to submit storefront order.' });
    }
  }

  const cfgCheck = resolveMysqlConfigForRequest(undefined, {});
  if (!cfgCheck.allowed || !cfgCheck.config) {
    return res.status(503).json({ success: false, error: 'Database is not configured.' });
  }
  let conn: mysql.Connection | null = null;
  try {
    conn = await openPinnedMySqlConnection(cfgCheck.config);
    const verifiedItems: Array<Record<string, any>> = [];
    let grandTotal = 0;
    for (const line of rawItems) {
      const fabId = String(line?.fabricId || line?.fabric?.id || '').trim();
      const qty = Number(line?.quantity);
      if (!fabId || !Number.isFinite(qty) || qty <= 0) continue;
      const [fabRows]: any = await conn.query(
        'SELECT `id`, `name`, `code`, `retailPrice`, `offerPrice` FROM `fabrics` WHERE `id` = ? LIMIT 1',
        [fabId]
      );
      const fab = Array.isArray(fabRows) ? fabRows[0] : null;
      if (!fab) {
        await conn.end();
        conn = null;
        return res.status(404).json({ success: false, error: `Product not found: ${fabId}` });
      }
      const unitPrice = Number(
        fab.offerPrice && Number(fab.offerPrice) > 0 ? fab.offerPrice : fab.retailPrice || 0
      );
      const lineTotal = Math.round((unitPrice * qty + Number.EPSILON) * 100) / 100;
      grandTotal = Math.round((grandTotal + lineTotal + Number.EPSILON) * 100) / 100;
      verifiedItems.push({
        fabricId: fabId,
        fabricName: fab.name || 'Fabric',
        fabricCode: fab.code || '',
        quantity: qty,
        unitPrice,
        lineTotal,
      });
    }
    if (verifiedItems.length === 0) {
      await conn.end();
      conn = null;
      return res.status(400).json({ success: false, error: 'No valid order items provided.' });
    }
    const itemsPayload = {
      lines: verifiedItems,
      customerName,
      customerPhone,
      customerEmail,
      deliveryAddress,
      paymentMethod,
      createdAt,
    };
    await conn.query(
      'INSERT INTO `storefront_orders` (`id`, `orderNumber`, `locationId`, `status`, `grandTotal`, `items`) VALUES (?, ?, ?, ?, ?, ?)',
      [orderId, orderNumber, branchId, 'pending', grandTotal, JSON.stringify(itemsPayload)]
    );
    await conn.end();
    conn = null;
    return res.json({
      success: true,
      order: {
        id: orderId,
        orderNumber,
        locationId: branchId,
        customerName,
        customerPhone,
        customerEmail,
        deliveryAddress,
        paymentMethod,
        status: 'pending',
        grandTotal,
        items: verifiedItems,
        createdAt,
      },
    });
  } catch (err: any) {
    if (conn) try { await conn.end(); } catch {}
    return res.status(500).json({ success: false, error: 'Failed to submit storefront order.' });
  }
});

// Public Web Storefront visitor analytics session tracker (Firestore + MySQL parity)
app.post('/api/public/storefront-session', apiRateLimiter, async (req, res) => {
  const body = req.body || {};
  const sessionId = String(body.id || '').trim();
  if (!/^[a-zA-Z0-9_-]{4,96}$/.test(sessionId)) {
    return res.status(400).json({ success: false, error: 'Invalid storefront session ID.' });
  }
  const durationRaw = Number(body.durationSeconds ?? 0);
  const durationSeconds = Number.isFinite(durationRaw)
    ? Math.max(0, Math.min(86400, Math.round(durationRaw)))
    : 0;
  const deviceType = ['mobile', 'tablet', 'desktop'].includes(String(body.deviceType))
    ? String(body.deviceType)
    : 'desktop';
  const entryMode = ['direct', 'qr_branch', 'customer_portal'].includes(String(body.entryMode))
    ? String(body.entryMode)
    : 'direct';
  const nowIso = new Date().toISOString();
  const payload = {
    id: sessionId,
    visitorId: String(body.visitorId || '').slice(0, 96),
    isReturningVisitor: Boolean(body.isReturningVisitor),
    startedAt: typeof body.startedAt === 'string' ? body.startedAt.slice(0, 64) : nowIso,
    lastActiveAt: typeof body.lastActiveAt === 'string' ? body.lastActiveAt.slice(0, 64) : nowIso,
    durationSeconds,
    deviceType,
    entryMode,
    isStaffPreview: Boolean(body.isStaffPreview),
    totalProductViews: Math.max(0, Math.min(10000, Math.round(Number(body.totalProductViews || 0)))),
    totalInquiries: Math.max(0, Math.min(1000, Math.round(Number(body.totalInquiries || 0)))),
    productViews: Array.isArray(body.productViews) ? body.productViews.slice(0, 50) : [],
    categoriesBrowsed: Array.isArray(body.categoriesBrowsed) ? body.categoriesBrowsed.slice(0, 20) : [],
    searchQueries: Array.isArray(body.searchQueries) ? body.searchQueries.slice(0, 20) : [],
    offersFilterUsed: Boolean(body.offersFilterUsed),
    timestamp: nowIso,
  };

  const state = resolveSystemDatabaseState({
    firebaseConfigured: getFirebaseProjectConfig().configured,
  });

  if (state.effectiveAuthoritativeBackend === 'firestore') {
    try {
      const fsDb = getAdminFirestore();
      await fsDb.collection('storefrontSessions').doc(sessionId).set(payload, { merge: true });
      return res.json({ success: true, id: sessionId });
    } catch {
      return res.status(500).json({ success: false, error: 'Failed to save storefront session.' });
    }
  }

  const cfgCheck = resolveMysqlConfigForRequest(undefined, {});
  if (!cfgCheck.allowed || !cfgCheck.config) {
    return res.status(200).json({ success: true, id: sessionId, skipped: true });
  }

  let conn: mysql.Connection | null = null;
  try {
    conn = await openPinnedMySqlConnection(cfgCheck.config);
    const [colRows]: any = await conn.query(
      'SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
      ['storefront_sessions']
    );
    const colSet = new Set<string>(
      Array.isArray(colRows) ? colRows.map((r: any) => String(r.COLUMN_NAME || '')) : []
    );
    if (colSet.size === 0) {
      await conn.end();
      return res.json({ success: true, id: sessionId, skipped: true });
    }

    const rowData: Record<string, any> = {};
    for (const [k, v] of Object.entries(payload)) {
      if (!colSet.has(k)) continue;
      if (typeof v === 'boolean') rowData[k] = v ? 1 : 0;
      else if (Array.isArray(v) || (v && typeof v === 'object')) rowData[k] = JSON.stringify(v);
      else rowData[k] = v;
    }

    const cols = Object.keys(rowData);
    const placeholders = cols.map(() => '?').join(', ');
    const updates = cols
      .filter((c) => c !== 'id' && c !== 'startedAt')
      .map((c) => `\`${c}\` = VALUES(\`${c}\`)`)
      .join(', ');
    await conn.query(
      `INSERT INTO \`storefront_sessions\` (${cols.map((c) => `\`${c}\``).join(', ')}) VALUES (${placeholders}) ON DUPLICATE KEY UPDATE ${updates || '`id` = VALUES(`id`)'}`,
      cols.map((c) => rowData[c])
    );
    await conn.end();
    conn = null;
    return res.json({ success: true, id: sessionId });
  } catch {
    if (conn) try { await conn.end(); } catch {}
    return res.status(500).json({ success: false, error: 'Failed to save storefront session.' });
  }
});

// Non-sensitive capabilities, Firebase config setup, and server-persisted authoritative backend selection
registerSystemProvisioningRoutes({
  app,
  apiRateLimiter,
  signingSecret: SESSION_SIGNING_SECRET,
});

// -------------------------------------------------------------
// Auth Session Endpoint (DB-Authoritative + Secret-Gated One-Time Bootstrap)
// -------------------------------------------------------------
app.post('/api/auth/terminal-session', apiRateLimiter, async (req, res) => {
  try {
    const { staffId, username, password, pin, firebaseIdToken, config: userConfig } = req.body || {};
    if (!staffId || typeof staffId !== 'string') {
      return res.status(400).json({ success: false, error: 'Valid staffId is required.' });
    }

    const activeProvider = enforceBackendExclusivity(res, userConfig?.activeProvider);
    if (!activeProvider) return;

    const reqSession = extractRequestSession(req);
    const providedBootstrapSecret = extractBootstrapSecret(req);
    const isMySqlProvider = activeProvider === 'mysql';

    if (!isMySqlProvider) {
      const proj = getFirebaseProjectConfig();
      if (!proj.configured) {
        return res.status(503).json({
          success: false,
          code: 'FIREBASE_NOT_CONFIGURED',
          error: proj.reason || 'Firebase project not configured.',
        });
      }

      try {
        const fsDb = getAdminFirestore();
        const bootstrap = providedBootstrapSecret
          ? await isFirestoreBootstrapMode(fsDb, { providedSecret: providedBootstrapSecret })
          : false;

        let authStaffId = String(staffId);
        let authUsername = String(username || staffId);
        let authName = String(username || staffId);
        let authRole = 'staff';
        let authLocation = 'all';
        let authSessionVersion = 1;

        if (bootstrap) {
          if (authStaffId !== 'usr_superadmin') {
            return res.status(403).json({
              success: false,
              code: 'BOOTSTRAP_RESTRICTED',
              error: 'Initial bootstrap session is restricted to primary administrator setup.',
            });
          }
          authRole = 'super_admin';
          authLocation = 'all';
        } else if (password || pin) {
          const credCheck = await verifyFirestoreStaffCredential({
            db: fsDb,
            usernameOrId: String(username || staffId),
            password,
            pin,
          });
          if (!credCheck.ok || !credCheck.user) {
            return res.status(401).json({
              success: false,
              error: credCheck.error || 'Invalid staff credentials.',
            });
          }
          authStaffId = credCheck.user.id;
          authUsername = credCheck.user.username;
          authName = credCheck.user.name;
          authRole = credCheck.user.role;
          authLocation = credCheck.user.assignedLocationId;
          authSessionVersion = credCheck.user.sessionVersion;
        } else {
          if (!reqSession) {
            return res.status(401).json({
              success: false,
              code: 'CREDENTIALS_REQUIRED',
              error: 'Valid password, PIN, or authenticated terminal session is required.',
            });
          }
          const liveActor = await resolveFirestoreLiveStaff(fsDb, reqSession.staffId);
          if (!liveActor) {
            return res.status(403).json({
              success: false,
              code: 'ACCOUNT_INVALID_OR_DEACTIVATED',
              error: 'Staff account does not exist or is deactivated.',
            });
          }
          if (Number(reqSession.sessionVersion ?? 1) !== liveActor.sessionVersion) {
            return res.status(401).json({
              success: false,
              code: 'SESSION_REVOKED',
              error: 'Session has been invalidated. Please sign in again.',
            });
          }
          if (liveActor.id !== staffId && liveActor.role !== 'super_admin') {
            return res.status(403).json({
              success: false,
              code: 'RBAC_FORBIDDEN',
              error: 'Only Super Admin may mint a terminal session for another staff member.',
            });
          }
          const targetUser =
            liveActor.id === staffId ? liveActor : await resolveFirestoreLiveStaff(fsDb, staffId);
          if (!targetUser) {
            return res.status(403).json({
              success: false,
              code: 'ACCOUNT_INVALID_OR_DEACTIVATED',
              error: 'Target staff account does not exist or is deactivated.',
            });
          }
          authStaffId = targetUser.id;
          authUsername = targetUser.username;
          authName = targetUser.name;
          authRole = targetUser.role;
          authLocation = targetUser.assignedLocationId;
          authSessionVersion = targetUser.sessionVersion;
        }

        let terminalSessionSynced = false;
        if (firebaseIdToken && typeof firebaseIdToken === 'string') {
          const syncRes = await syncFirestoreTerminalSessionDoc({
            db: fsDb,
            adminAuth: getAdminAuth(),
            firebaseIdToken,
            user: {
              id: authStaffId,
              username: authUsername,
              role: authRole,
              assignedLocationId: authLocation,
            },
          });
          terminalSessionSynced = syncRes.synced;
        }

        const rememberMe = reqSession?.rememberMe === true;
        const token = issueSessionTokenForUser(
          {
            id: authStaffId,
            username: authUsername,
            name: authName,
            role: authRole,
            assignedLocationId: authLocation,
            sessionVersion: authSessionVersion,
          },
          SESSION_SIGNING_SECRET,
          { rememberMe, ...(rememberMe && reqSession?.exp ? { expOverride: reqSession.exp } : {}) }
        );
        setSessionCookie(res, token, { rememberMe });

        return res.json({
          success: true,
          token,
          staffId: authStaffId,
          username: authUsername,
          name: authName,
          role: authRole,
          assignedLocationId: authLocation,
          sessionVersion: authSessionVersion,
          terminalSessionSynced,
        });
      } catch (fsErr: any) {
        if (isFirestoreAdminPermissionError(fsErr)) {
          return res.status(503).json({
            success: false,
            code: 'FIRESTORE_ADMIN_IAM_REQUIRED',
            error:
              'Backend Firestore access requires Cloud IAM permission (roles/datastore.user) on the active runtime service account.',
          });
        }
        return res.status(500).json({
          success: false,
          error: sanitizeServerErrorMessage(fsErr, 'Firestore terminal session verification failed.'),
        });
      }
    }

    const bootstrapSecretValid = Boolean(
      providedBootstrapSecret && verifyServerBootstrapSecret({ providedSecret: providedBootstrapSecret }).valid
    );
    const cfgCheck = resolveMysqlConfigForRequest(userConfig, {
      authRole: reqSession?.role,
      isBootstrap: bootstrapSecretValid,
    });
    if (!cfgCheck.allowed || !cfgCheck.config) {
      return res.status(cfgCheck.statusCode || 403).json({
        success: false,
        code: cfgCheck.code || 'CLIENT_MYSQL_CONFIG_FORBIDDEN',
        error: cfgCheck.error,
      });
    }
    const cfg = cfgCheck.config;

    let conn: mysql.Connection | null = null;
    let authoritativeStaffId = String(staffId);
    let authoritativeUsername = String(username || staffId);
    let authoritativeName = String(username || staffId);
    let authoritativeRole = 'staff';
    let authoritativeLocation = 'all';
    let authoritativeSessionVersion = 1;

    try {
      conn = await openPinnedMySqlConnection(cfg);
      const bootstrapSecretCheck = providedBootstrapSecret
        ? verifyServerBootstrapSecret({ providedSecret: providedBootstrapSecret })
        : { valid: false };
      const eligibleCheck = bootstrapSecretCheck.valid
        ? await isMySqlBootstrapEligible(conn)
        : { eligible: false };
      const isVerifiedBootstrap = bootstrapSecretCheck.valid && eligibleCheck.eligible;

      if (isVerifiedBootstrap) {
        if (authoritativeStaffId !== 'usr_superadmin') {
          await conn.end();
          return res.status(403).json({
            success: false,
            code: 'BOOTSTRAP_RESTRICTED',
            error: 'Initial bootstrap session is restricted to the primary administrator setup.',
          });
        }
        authoritativeRole = 'super_admin';
        authoritativeLocation = 'all';
      } else if (password || pin) {
        const credCheck = await verifyMySqlStaffCredential({
          conn,
          usernameOrId: String(username || staffId),
          password,
          pin,
        });
        if (!credCheck.ok || !credCheck.user) {
          await conn.end();
          return res.status(401).json({ success: false, error: credCheck.error || 'Invalid staff credentials.' });
        }
        authoritativeStaffId = credCheck.user.id;
        authoritativeUsername = credCheck.user.username;
        authoritativeName = credCheck.user.name;
        authoritativeRole = credCheck.user.role;
        authoritativeLocation = credCheck.user.assignedLocationId;
        authoritativeSessionVersion = credCheck.user.sessionVersion;
      } else {
        if (!reqSession) {
          await conn.end();
          return res.status(401).json({
            success: false,
            code: 'CREDENTIALS_REQUIRED',
            error: 'Valid password, PIN, or authenticated terminal session is required.',
          });
        }
        const liveActor = await resolveMySqlLiveStaff(conn, reqSession.staffId, reqSession);
        if (!liveActor.ok || !liveActor.user) {
          await conn.end();
          return res.status(liveActor.statusCode || 403).json({
            success: false,
            code: liveActor.code || 'ACCOUNT_INVALID_OR_DEACTIVATED',
            error: liveActor.error || 'Staff account deactivated or session revoked.',
          });
        }
        if (liveActor.user.id !== staffId && liveActor.user.role !== 'super_admin') {
          await conn.end();
          return res.status(403).json({
            success: false,
            code: 'RBAC_FORBIDDEN',
            error: 'Only Super Admin may mint a session for another staff member.',
          });
        }
        const targetCheck =
          liveActor.user.id === staffId ? liveActor : await resolveMySqlLiveStaff(conn, staffId);
        if (!targetCheck.ok || !targetCheck.user) {
          await conn.end();
          return res.status(targetCheck.statusCode || 403).json({
            success: false,
            code: targetCheck.code || 'ACCOUNT_INVALID_OR_DEACTIVATED',
            error: targetCheck.error || 'Target staff account missing or deactivated.',
          });
        }
        authoritativeStaffId = targetCheck.user.id;
        authoritativeUsername = targetCheck.user.username;
        authoritativeName = targetCheck.user.name;
        authoritativeRole = targetCheck.user.role;
        authoritativeLocation = targetCheck.user.assignedLocationId;
        authoritativeSessionVersion = targetCheck.user.sessionVersion;
      }

      await conn.end();
      conn = null;
    } catch (dbErr: any) {
      if (conn) {
        try { await conn.end(); } catch {}
      }
      if (dbErr?.code === 'SSRF_BLOCKED' || dbErr?.code === 'SSRF_DNS_PRIVATE_IP' || dbErr?.code === 'SSRF_PORT_BLOCKED') {
        return res.status(400).json({ success: false, code: dbErr.code, error: dbErr.message });
      }
      return res.status(503).json({
        success: false,
        code: 'AUTH_DB_UNAVAILABLE',
        error: formatMySqlError(dbErr, cfg),
      });
    }

    const rememberMe = reqSession?.rememberMe === true;
    const token = issueSessionTokenForUser(
      {
        id: authoritativeStaffId,
        username: authoritativeUsername,
        name: authoritativeName,
        role: authoritativeRole,
        assignedLocationId: authoritativeLocation,
        sessionVersion: authoritativeSessionVersion,
      },
      SESSION_SIGNING_SECRET,
      { rememberMe, ...(rememberMe && reqSession?.exp ? { expOverride: reqSession.exp } : {}) }
    );
    setSessionCookie(res, token, { rememberMe });

    return res.json({
      success: true,
      token,
      staffId: authoritativeStaffId,
      role: authoritativeRole,
      assignedLocationId: authoritativeLocation,
      sessionVersion: authoritativeSessionVersion,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: sanitizeServerErrorMessage(err, 'Session minting failed'),
    });
  }
});

// Server-side hashed staff profile & credential upsert (automatically invalidates old tokens on security change)
app.post('/api/auth/staff-upsert', apiRateLimiter, async (req, res) => {
  const reqSession = extractRequestSession(req);
  const providedBootstrapSecret = extractBootstrapSecret(req);
  const { staffUser, password, pin, invalidateSessions, config: userConfig } = req.body || {};

  if (!staffUser?.id || !staffUser?.username || !VALID_STAFF_ROLES.includes(staffUser?.role)) {
    return res.status(400).json({ success: false, error: 'Valid staffUser (id, username, role) is required.' });
  }

  const activeProvider = enforceBackendExclusivity(res, userConfig?.activeProvider);
  if (!activeProvider) return;

  const isMySqlProvider = activeProvider === 'mysql';
  if (!isMySqlProvider) {
    try {
      const fsDb = getAdminFirestore();
      const bootstrap = providedBootstrapSecret
        ? await isFirestoreBootstrapMode(fsDb, { providedSecret: providedBootstrapSecret })
        : false;

      if (!bootstrap) {
        if (!reqSession) {
          return res.status(401).json({
            success: false,
            code: 'UNAUTHORIZED',
            error: 'Super Admin session required to create or update staff credentials.',
          });
        }
        const liveActor = await resolveFirestoreLiveStaff(fsDb, reqSession.staffId);
        if (!liveActor) {
          return res.status(403).json({
            success: false,
            code: 'ACCOUNT_INVALID_OR_DEACTIVATED',
            error: 'Staff account missing or deactivated.',
          });
        }
        if (Number(reqSession.sessionVersion ?? 1) !== liveActor.sessionVersion) {
          return res.status(401).json({
            success: false,
            code: 'SESSION_REVOKED',
            error: 'Session has been invalidated. Please sign in again.',
          });
        }
        if (liveActor.role !== 'super_admin') {
          return res.status(403).json({
            success: false,
            code: 'RBAC_FORBIDDEN',
            error: 'Only Super Admin (or verified one-time initial bootstrap setup) can create or modify staff credentials.',
          });
        }
      } else if (staffUser.role !== 'super_admin') {
        return res.status(403).json({
          success: false,
          code: 'BOOTSTRAP_RESTRICTED',
          error: 'Initial bootstrap account must have super_admin role.',
        });
      }

      const sanitized = await upsertFirestoreStaffWithCredentials({
        db: fsDb,
        staffUser,
        password: typeof password === 'string' && password.length > 0 ? password : undefined,
        pin: typeof pin === 'string' && pin.length > 0 ? pin : undefined,
        invalidateSessions: Boolean(invalidateSessions),
        sealBootstrap: bootstrap,
      });
      return res.json({ success: true, staffId: staffUser.id, staffUser: sanitized });
    } catch (fsErr: any) {
      if (isFirestoreAdminPermissionError(fsErr)) {
        return res.status(503).json({
          success: false,
          code: 'FIRESTORE_ADMIN_IAM_REQUIRED',
          error:
            'Backend Firestore access requires Cloud IAM permission (roles/datastore.user) on the runtime service account.',
        });
      }
      return res.status(400).json({
        success: false,
        error: sanitizeServerErrorMessage(fsErr, 'Failed to update staff record in Firestore.'),
      });
    }
  }

  const bootstrapSecretValid = Boolean(
    providedBootstrapSecret && verifyServerBootstrapSecret({ providedSecret: providedBootstrapSecret }).valid
  );
  const cfgCheck = resolveMysqlConfigForRequest(userConfig, {
    authRole: reqSession?.role,
    isBootstrap: bootstrapSecretValid,
  });
  if (!cfgCheck.allowed || !cfgCheck.config) {
    return res.status(cfgCheck.statusCode || 403).json({
      success: false,
      code: cfgCheck.code || 'CLIENT_MYSQL_CONFIG_FORBIDDEN',
      error: cfgCheck.error,
    });
  }
  const cfg = cfgCheck.config;

  let conn: mysql.Connection | null = null;
  try {
    conn = await openPinnedMySqlConnection(cfg);
    const resolvedAuth = await resolveMySqlAuthContext(conn, reqSession, providedBootstrapSecret);
    if (resolvedAuth.authErrorStatus && !resolvedAuth.isBootstrapMode) {
      await conn.end();
      conn = null;
      return res.status(resolvedAuth.authErrorStatus).json({
        success: false,
        code: resolvedAuth.authErrorCode || 'UNAUTHORIZED',
        error: resolvedAuth.authErrorReason || 'Session revoked or account disabled.',
      });
    }
    if (!resolvedAuth.authenticated || (resolvedAuth.role !== 'super_admin' && !resolvedAuth.isBootstrapMode)) {
      await conn.end();
      conn = null;
      return res.status(403).json({
        success: false,
        code: 'RBAC_FORBIDDEN',
        error: 'Only Super Admin (or verified one-time initial bootstrap setup) can create or modify staff credentials.',
      });
    }
    if (resolvedAuth.isBootstrapMode && staffUser.role !== 'super_admin') {
      await conn.end();
      conn = null;
      return res.status(403).json({
        success: false,
        code: 'BOOTSTRAP_RESTRICTED',
        error: 'Initial bootstrap account must have super_admin role.',
      });
    }

    const result = await upsertMySqlStaffWithCredentials({
      conn,
      staffUser,
      password: typeof password === 'string' && password.length > 0 ? password : undefined,
      pin: typeof pin === 'string' && pin.length > 0 ? pin : undefined,
      invalidateSessions: Boolean(invalidateSessions),
      sealBootstrap: Boolean(resolvedAuth.isBootstrapMode),
    });
    await conn.end();
    conn = null;
    return res.json({ success: true, staffId: staffUser.id, sessionVersion: result.sessionVersion });
  } catch (err: any) {
    if (conn) {
      try { await conn.end(); } catch {}
    }
    return res.status(400).json({ success: false, error: formatMySqlError(err, cfg), code: err?.code });
  }
});

// Server-side Firestore migration push & Super Admin wipe
app.post('/api/db/firestore/push-migration', apiRateLimiter, async (req, res) => {
  const activeProvider = enforceBackendExclusivity(res, 'firestore');
  if (!activeProvider) return;
  const session = extractRequestSession(req);
  const providedBootstrapSecret = extractBootstrapSecret(req);
  try {
    const fsDb = getAdminFirestore();
    const bootstrap = providedBootstrapSecret
      ? await isFirestoreBootstrapMode(fsDb, { providedSecret: providedBootstrapSecret })
      : false;

    if (!bootstrap) {
      if (!session) {
        return res.status(401).json({
          success: false,
          code: 'UNAUTHORIZED',
          error: 'Verified Super Admin session required for database migration.',
        });
      }
      const liveActor = await resolveFirestoreLiveStaff(fsDb, session.staffId);
      if (!liveActor) {
        return res.status(403).json({
          success: false,
          code: 'ACCOUNT_INVALID_OR_DEACTIVATED',
          error: 'Staff account missing or deactivated.',
        });
      }
      if (Number(session.sessionVersion ?? 1) !== liveActor.sessionVersion) {
        return res.status(401).json({
          success: false,
          code: 'SESSION_REVOKED',
          error: 'Session has been invalidated. Please sign in again.',
        });
      }
      if (liveActor.role !== 'super_admin') {
        return res.status(403).json({
          success: false,
          code: 'RBAC_FORBIDDEN',
          error: 'Only Super Admin can push bulk migration data to Firestore.',
        });
      }
    }
    const { collections } = req.body || {};
    if (!collections || typeof collections !== 'object') {
      return res.status(400).json({ success: false, error: 'collections object required.' });
    }
    const result = await pushMigrationToFirestoreAdmin({ db: fsDb, collections });
    return res.json({ success: true, ...result });
  } catch (err: any) {
    if (isFirestoreAdminPermissionError(err)) {
      return res.status(503).json({
        success: false,
        code: 'FIRESTORE_ADMIN_IAM_REQUIRED',
        error: 'Backend Firestore access requires Cloud IAM permission (roles/datastore.user).',
      });
    }
    return res.status(500).json({
      success: false,
      error: sanitizeServerErrorMessage(err, 'Firestore migration failed.'),
    });
  }
});

app.post('/api/db/firestore/wipe-operational', apiRateLimiter, async (req, res) => {
  const activeProvider = enforceBackendExclusivity(res, 'firestore');
  if (!activeProvider) return;
  const session = extractRequestSession(req);
  if (!session) {
    return res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      error: 'Verified Super Admin session required for operational wipe.',
    });
  }
  try {
    const fsDb = getAdminFirestore();
    const liveActor = await resolveFirestoreLiveStaff(fsDb, session.staffId);
    if (!liveActor) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_INVALID_OR_DEACTIVATED',
        error: 'Staff account missing or deactivated.',
      });
    }
    if (Number(session.sessionVersion ?? 1) !== liveActor.sessionVersion) {
      return res.status(401).json({
        success: false,
        code: 'SESSION_REVOKED',
        error: 'Session has been invalidated. Please sign in again.',
      });
    }
    if (liveActor.role !== 'super_admin') {
      return res.status(403).json({
        success: false,
        code: 'RBAC_FORBIDDEN',
        error: 'Only Super Admin can wipe operational Firestore collections.',
      });
    }
    const result = await wipeOperationalFirestoreAdmin({
      db: fsDb,
      preserveStaffId: String(req.body?.preserveStaffId || liveActor.id),
    });
    await sealFirestoreBootstrapState(fsDb, liveActor.id);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    if (isFirestoreAdminPermissionError(err)) {
      return res.status(503).json({
        success: false,
        code: 'FIRESTORE_ADMIN_IAM_REQUIRED',
        error: 'Backend Firestore access requires Cloud IAM permission (roles/datastore.user).',
      });
    }
    return res.status(500).json({
      success: false,
      error: sanitizeServerErrorMessage(err, 'Firestore wipe failed.'),
    });
  }
});

app.post('/api/db/firestore/export-backup', apiRateLimiter, async (req, res) => {
  const activeProvider = enforceBackendExclusivity(res, 'firestore');
  if (!activeProvider) return;
  const session = extractRequestSession(req);
  if (!session) {
    return res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      error: 'Verified Super Admin session required to export a full Firestore backup.',
    });
  }
  try {
    const fsDb = getAdminFirestore();
    const liveActor = await resolveFirestoreLiveStaff(fsDb, session.staffId);
    if (!liveActor) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_INVALID_OR_DEACTIVATED',
        error: 'Staff account missing or deactivated.',
      });
    }
    if (Number(session.sessionVersion ?? 1) !== liveActor.sessionVersion) {
      return res.status(401).json({
        success: false,
        code: 'SESSION_REVOKED',
        error: 'Session has been invalidated. Please sign in again.',
      });
    }
    if (liveActor.role !== 'super_admin') {
      return res.status(403).json({
        success: false,
        code: 'RBAC_FORBIDDEN',
        error: 'Only Super Admin can export a full Firestore backup.',
      });
    }
    const exported = await exportAllFirestoreAdmin({ db: fsDb });
    const snapshot: Record<string, any> = {
      version: '2.7',
      exportedAt: new Date().toISOString(),
      sourceBackend: 'firestore',
    };
    for (const [col, docs] of Object.entries(exported.collections)) {
      if (col === 'storeSettings') {
        const cfg = docs.find((d) => d.id === 'global_config') || docs[0];
        if (cfg?.data) snapshot.storeSettings = cfg.data;
        continue;
      }
      const key = col === 'posShifts' ? 'shifts' : col;
      snapshot[key] = docs.map((d) => ({ id: d.id, ...d.data }));
    }
    return res.json({
      success: true,
      snapshot,
      totalRecords: exported.totalRecords,
      errors: exported.errors,
    });
  } catch (err: any) {
    if (isFirestoreAdminPermissionError(err)) {
      return res.status(503).json({
        success: false,
        code: 'FIRESTORE_ADMIN_IAM_REQUIRED',
        error: 'Backend Firestore access requires Cloud IAM permission (roles/datastore.user).',
      });
    }
    return res.status(500).json({
      success: false,
      error: sanitizeServerErrorMessage(err, 'Firestore backup export failed.'),
    });
  }
});

registerErpServerRoutes({
  app,
  signingSecret: SESSION_SIGNING_SECRET,
  apiRateLimiter,
  getMysqlConfig,
  resolveMysqlConfig: resolveMysqlConfigForRequest,
  resolvePersistedBackend: () => readPersistedBackendAuthority()?.authoritativeBackend || null,
  resolveSystemState: () =>
    resolveSystemDatabaseState({
      env: process.env,
      firebaseConfigured: getFirebaseProjectConfig().configured,
    }),
  isPrivateOrRestrictedHost,
  validateMysqlDestination: resolveAndValidateMySqlDestination,
  createConnection: (cfg: ServerOwnedMysqlConfig) => openPinnedMySqlConnection(cfg),
  formatMySqlError,
});

// -------------------------------------------------------------
// Database Endpoints with Strict Server-Owned Config + RBAC + SSRF Pinning
// -------------------------------------------------------------

// 1. Test live MySQL connection (Verified Staff or Validated Bootstrap Secret)
app.post('/api/db/mysql/test', apiRateLimiter, async (req, res) => {
  const activeProvider = enforceBackendExclusivity(res, 'mysql');
  if (!activeProvider) return;
  const reqSession = extractRequestSession(req);
  const providedBootstrapSecret = extractBootstrapSecret(req);
  const bootstrapSecretValid = Boolean(
    providedBootstrapSecret && verifyServerBootstrapSecret({ providedSecret: providedBootstrapSecret }).valid
  );
  const cfgCheck = resolveMysqlConfigForRequest(req.body?.config || req.body, {
    authRole: reqSession?.role,
    isBootstrap: bootstrapSecretValid,
  });
  if (!cfgCheck.allowed || !cfgCheck.config) {
    return res.status(cfgCheck.statusCode || 403).json({
      success: false,
      code: cfgCheck.code || 'CLIENT_MYSQL_CONFIG_FORBIDDEN',
      error: cfgCheck.error,
    });
  }
  const config = cfgCheck.config;

  if (!isValidSqlIdentifier(config.database)) {
    return res.status(400).json({ success: false, error: 'Invalid database name identifier.' });
  }

  let conn: mysql.Connection | null = null;
  try {
    conn = await openPinnedMySqlConnection(config, { includeDatabase: false });

    const [rows]: any = await conn.query('SELECT VERSION() AS version');
    const version = rows?.[0]?.version || 'MySQL';

    let dbExists = false;
    try {
      await conn.query(`USE \`${config.database}\``);
      dbExists = true;
    } catch {
      dbExists = false;
    }

    if (dbExists) {
      const resolvedAuth = await resolveMySqlAuthContext(conn, reqSession, providedBootstrapSecret);
      if (resolvedAuth.authErrorStatus && !resolvedAuth.isBootstrapMode) {
        await conn.end();
        conn = null;
        return res.status(resolvedAuth.authErrorStatus).json({
          success: false,
          code: resolvedAuth.authErrorCode || 'UNAUTHORIZED',
          error: resolvedAuth.authErrorReason || 'Session revoked or deactivated.',
        });
      }
      const authCheck = authorizeMySqlOperation({ table: 'store_settings', operation: 'READ', auth: resolvedAuth });
      if (!authCheck.allowed && !resolvedAuth.isBootstrapMode && !resolvedAuth.authenticated) {
        await conn.end();
        conn = null;
        return res.status(401).json({ success: false, code: 'RBAC_FORBIDDEN', error: 'Verified staff session required to probe database.' });
      }
    } else if (!reqSession && !verifyServerBootstrapSecret({ providedSecret: providedBootstrapSecret }).valid) {
      await conn.end();
      conn = null;
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'Verified staff session or bootstrap secret required to probe MySQL.',
      });
    }

    await conn.end();
    conn = null;

    return res.json({
      success: true,
      message: `Successfully connected to MySQL server (Version: ${version}) at ${config.host}:${config.port}. Database "${config.database}" ${dbExists ? 'is ready' : 'will be created on migration'}.`,
      version,
      database: config.database,
      dbExists,
    });
  } catch (err: any) {
    if (conn) {
      try { await conn.end(); } catch {}
    }
    const isSsrf = err?.code === 'SSRF_BLOCKED' || err?.code === 'SSRF_DNS_PRIVATE_IP' || err?.code === 'SSRF_PORT_BLOCKED';
    return res.status(400).json({
      success: false,
      error: formatMySqlError(err, config),
      code: err?.code,
      ...(isSsrf ? { isRestrictedHost: true } : {}),
    });
  }
});

// 2. Versioned Server-Controlled Schema Migrations (Super Admin OR Secret-Gated Bootstrap ONLY; Raw client SQL blocked)
app.post('/api/db/mysql/migrate-now', apiRateLimiter, async (req, res) => {
  const activeProvider = enforceBackendExclusivity(res, 'mysql');
  if (!activeProvider) return;
  const reqSession = extractRequestSession(req);
  const providedBootstrapSecret = extractBootstrapSecret(req);
  const { sql, migrationVersion, config: userConfig } = req.body || {};

  // Strictly block arbitrary browser-supplied SQL on /api/db/mysql/migrate-now
  if (typeof sql === 'string' && sql.trim().length > 0) {
    return res.status(403).json({
      success: false,
      code: 'ARBITRARY_MIGRATION_SQL_FORBIDDEN',
      error:
        'Arbitrary browser-supplied SQL execution is disabled. Supply a server-controlled migrationVersion (e.g., "migration_001", "latest").',
    });
  }

  const requestedVersion = String(migrationVersion || 'latest').trim();
  const planCheck = resolveMigrationPlan(requestedVersion);
  if (!planCheck.ok) {
    return res.status(400).json({
      success: false,
      code: 'UNKNOWN_MIGRATION_VERSION',
      error: planCheck.error,
    });
  }

  const bootstrapSecretValid = Boolean(
    providedBootstrapSecret && verifyServerBootstrapSecret({ providedSecret: providedBootstrapSecret }).valid
  );
  const cfgCheck = resolveMysqlConfigForRequest(userConfig, {
    authRole: reqSession?.role,
    isBootstrap: bootstrapSecretValid,
  });
  if (!cfgCheck.allowed || !cfgCheck.config) {
    return res.status(cfgCheck.statusCode || 403).json({
      success: false,
      code: cfgCheck.code || 'CLIENT_MYSQL_CONFIG_FORBIDDEN',
      error: cfgCheck.error,
    });
  }
  const config = cfgCheck.config;

  if (!isValidSqlIdentifier(config.database)) {
    return res.status(400).json({ success: false, error: 'Invalid database name identifier.' });
  }

  let conn: mysql.Connection | null = null;
  try {
    try {
      conn = await openPinnedMySqlConnection(config);
    } catch (directErr: any) {
      if (directErr?.code === 'ER_BAD_DB_ERROR') {
        const bootstrapAllowedForCreate = verifyServerBootstrapSecret({ providedSecret: providedBootstrapSecret }).valid;
        if (!bootstrapAllowedForCreate && reqSession?.role !== 'super_admin') {
          return res.status(403).json({
            success: false,
            code: 'BOOTSTRAP_SECRET_REQUIRED',
            error: 'Super Admin authentication or valid ERP_BOOTSTRAP_SECRET is required to initialize database schema.',
          });
        }
        conn = await openPinnedMySqlConnection(config, { includeDatabase: false });
        await conn.query(
          `CREATE DATABASE IF NOT EXISTS \`${config.database}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
        );
        await conn.query(`USE \`${config.database}\``);
      } else {
        throw directErr;
      }
    }

    const resolvedAuth = await resolveMySqlAuthContext(conn, reqSession, providedBootstrapSecret);
    if (resolvedAuth.authErrorStatus && !resolvedAuth.isBootstrapMode) {
      await conn.end();
      conn = null;
      return res.status(resolvedAuth.authErrorStatus).json({
        success: false,
        code: resolvedAuth.authErrorCode || 'UNAUTHORIZED',
        error: resolvedAuth.authErrorReason || 'Session revoked or account disabled.',
      });
    }

    const migDecision = authorizeMySqlOperation({
      table: 'store_settings',
      operation: 'MIGRATE',
      auth: resolvedAuth,
    });
    if (!migDecision.allowed) {
      await conn.end();
      conn = null;
      return res.status(migDecision.statusCode).json({
        success: false,
        code: migDecision.code,
        error: migDecision.reason,
      });
    }

    const actorId = resolvedAuth.staffId || (resolvedAuth.isBootstrapMode ? 'bootstrap_admin' : 'super_admin');
    const result = await applyServerMysqlMigrations({
      conn,
      requestedVersion,
      actorId,
    });

    if (resolvedAuth.isBootstrapMode) {
      try {
        const [staffRows]: any = await conn.query('SELECT id FROM `staff_users` LIMIT 1');
        if (Array.isArray(staffRows) && staffRows.length > 0) {
          await sealMySqlBootstrapState(conn, actorId);
        }
      } catch {}
    }

    await conn.end();
    conn = null;

    return res.json({
      success: true,
      message: `Server migration complete! Applied: [${result.appliedVersions.join(', ') || 'none'}], Skipped: [${result.skippedVersions.join(', ') || 'none'}]. Database "${config.database}" contains ${result.tables.length} tables.`,
      appliedVersions: result.appliedVersions,
      skippedVersions: result.skippedVersions,
      tables: result.tables,
    });
  } catch (err: any) {
    if (conn) {
      try { await conn.end(); } catch {}
    }
    const isConnRefused = ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'PROTOCOL_CONNECTION_LOST'].includes(err?.code);
    const isSsrf = err?.code === 'SSRF_BLOCKED' || err?.code === 'SSRF_DNS_PRIVATE_IP' || err?.code === 'SSRF_PORT_BLOCKED';
    return res.status(400).json({
      success: false,
      isUnreachable: isConnRefused,
      ...(isSsrf ? { isRestrictedHost: true } : {}),
      error: formatMySqlError(err, config),
      code: err?.code,
    });
  }
});

// 3. Live mutation endpoint for non-atomic catalog/settings tables
app.post('/api/db/mysql/mutate', apiRateLimiter, async (req, res) => {
  const activeProvider = enforceBackendExclusivity(res, 'mysql');
  if (!activeProvider) return;
  const reqSession = extractRequestSession(req);
  const providedBootstrapSecret = extractBootstrapSecret(req);
  const reqAuth = toMySqlAuthContext(reqSession);
  const { table, operation, data, config: userConfig } = req.body || {};

  if (!table || !isValidSqlIdentifier(table)) {
    return res.status(400).json({ success: false, error: 'Invalid or disallowed table identifier' });
  }
  if (!data || typeof data !== 'object') {
    return res.status(400).json({ success: false, error: 'Valid mutation data object required' });
  }

  const keys = Object.keys(data);
  for (const k of keys) {
    if (!isValidSqlIdentifier(k)) {
      return res.status(400).json({ success: false, error: `Invalid column identifier: "${k}"` });
    }
  }

  const normalizedOp: 'INSERT' | 'UPDATE' | 'DELETE' =
    operation === 'DELETE' ? 'DELETE' : operation === 'UPDATE' ? 'UPDATE' : 'INSERT';

  // Fast pre-connection RBAC & schema guard (blocks atomic-only ERP tables before touching DB)
  const preCheck = authorizeMySqlOperation({
    table,
    operation: normalizedOp,
    data,
    auth: reqAuth,
  });
  if (
    !preCheck.allowed &&
    (preCheck.code === 'MUTATION_VIA_ATOMIC_ERP_ONLY' ||
      preCheck.code === 'IMMUTABLE_LEDGER' ||
      preCheck.code === 'DISALLOWED_TABLE' ||
      preCheck.code === 'VALIDATION_FAILED')
  ) {
    return res.status(preCheck.statusCode).json({
      success: false,
      code: preCheck.code,
      error: preCheck.reason,
    });
  }

  const bootstrapSecretValid = Boolean(
    providedBootstrapSecret && verifyServerBootstrapSecret({ providedSecret: providedBootstrapSecret }).valid
  );
  const cfgCheck = resolveMysqlConfigForRequest(userConfig, {
    authRole: reqSession?.role,
    isBootstrap: bootstrapSecretValid,
  });
  if (!cfgCheck.allowed || !cfgCheck.config) {
    return res.status(cfgCheck.statusCode || 403).json({
      success: false,
      code: cfgCheck.code || 'CLIENT_MYSQL_CONFIG_FORBIDDEN',
      error: cfgCheck.error,
    });
  }
  const config = cfgCheck.config;

  let conn: mysql.Connection | null = null;
  try {
    conn = await openPinnedMySqlConnection(config);

    const resolvedAuth = await resolveMySqlAuthContext(conn, reqSession, providedBootstrapSecret);
    if (resolvedAuth.authErrorStatus && !resolvedAuth.isBootstrapMode) {
      await conn.end();
      conn = null;
      return res.status(resolvedAuth.authErrorStatus).json({
        success: false,
        code: resolvedAuth.authErrorCode || 'UNAUTHORIZED',
        error: resolvedAuth.authErrorReason || 'Staff session revoked or account disabled.',
      });
    }

    const dbCheck = authorizeMySqlOperation({
      table,
      operation: normalizedOp,
      data,
      auth: resolvedAuth,
    });
    if (!dbCheck.allowed) {
      await conn.end();
      conn = null;
      return res.status(dbCheck.statusCode).json({
        success: false,
        code: dbCheck.code,
        error: dbCheck.reason,
      });
    }

    const safeTable = normalizeMysqlTableName(table);

    let existingRow: Record<string, any> | null = null;
    if (
      (normalizedOp === 'UPDATE' || normalizedOp === 'INSERT' || normalizedOp === 'DELETE') &&
      data.id &&
      [
        'return_vouchers',
        'system_alerts',
        'staff_users',
        'fabrics',
        'customers',
        'suppliers',
        'tailoring_orders',
        'bank_accounts',
        'rfqs',
        'supplier_quotations',
        'locations',
        'float_discrepancy_alerts',
        'branch_chats',
        'storefront_orders',
      ].includes(safeTable)
    ) {
      const [rows]: any = await conn.query(`SELECT * FROM \`${safeTable}\` WHERE id = ? LIMIT 1`, [data.id]);
      existingRow = rows?.[0] || null;
    }

    if (existingRow) {
      const immutableCheck = authorizeMySqlOperation({
        table,
        operation: normalizedOp,
        data,
        existingData: existingRow,
        auth: resolvedAuth,
      });
      if (!immutableCheck.allowed) {
        await conn.end();
        conn = null;
        return res.status(immutableCheck.statusCode).json({
          success: false,
          code: immutableCheck.code,
          error: immutableCheck.reason,
        });
      }
    }

    const sanitizedWriteData: Record<string, any> = { ...data };
    if (safeTable === 'staff_users' && existingRow) {
      if (typeof sanitizedWriteData.password === 'string' && sanitizedWriteData.password.startsWith('[SECURED_')) {
        sanitizedWriteData.password = existingRow.password ?? '';
      }
      if (typeof sanitizedWriteData.pin === 'string' && sanitizedWriteData.pin.startsWith('[SECURED_')) {
        sanitizedWriteData.pin = existingRow.pin ?? '';
      }
    }

    if (
      (safeTable === 'rfqs' || safeTable === 'supplier_quotations') &&
      normalizedOp !== 'DELETE' &&
      sanitizedWriteData.supplierId
    ) {
      const [supRows]: any = await conn.query(
        'SELECT `id`, `locationId` FROM `suppliers` WHERE `id` = ? LIMIT 1',
        [String(sanitizedWriteData.supplierId)]
      );
      const supRow = supRows?.[0];
      if (!supRow) {
        await conn.end();
        conn = null;
        return res.status(400).json({
          success: false,
          code: 'INVALID_SUPPLIER_REFERENCE',
          error: `Referenced supplier "${sanitizedWriteData.supplierId}" does not exist.`,
        });
      }
      const callerBranch =
        typeof resolvedAuth.assignedLocationId === 'string'
          ? resolvedAuth.assignedLocationId.trim()
          : '';
      const isGlobalCaller =
        resolvedAuth.role === 'super_admin' ||
        ((resolvedAuth.role === 'accountant' || resolvedAuth.role === 'auditor') &&
          callerBranch === 'all');
      if (
        !isGlobalCaller &&
        (!callerBranch || (supRow.locationId && String(supRow.locationId) !== callerBranch))
      ) {
        await conn.end();
        conn = null;
        return res.status(403).json({
          success: false,
          code: 'BRANCH_SCOPE_DENIED',
          error: !callerBranch
            ? 'Operator has no assigned branch scope for supplier validation.'
            : `Supplier "${sanitizedWriteData.supplierId}" belongs to another branch.`,
        });
      }
    }

    if (normalizedOp === 'DELETE' && sanitizedWriteData.id) {
      await conn.query(`DELETE FROM \`${safeTable}\` WHERE id = ?`, [sanitizedWriteData.id]);
    } else if (safeTable === 'activity_logs') {
      // Append-only, strictly server-stamped activity log (NOT authoritative audit_events):
      // Never accept client-forged actorId, actorName, actorRole, timestamp, branchId, or approval fields.
      await insertActivityLogAppendOnlySql(conn, {
        id: String(sanitizedWriteData.id || `act_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`),
        action: String(sanitizedWriteData.action || sanitizedWriteData.actionType || 'STAFF_ACTIVITY'),
        summary: sanitizedWriteData.summary ? String(sanitizedWriteData.summary) : undefined,
        actorId: resolvedAuth.staffId || 'unknown',
        actorName: resolvedAuth.name || resolvedAuth.staffId || 'unknown',
        actorRole: resolvedAuth.role || 'staff',
        branchId: resolvedAuth.assignedLocationId || (resolvedAuth.role === 'super_admin' ? 'all' : 'unassigned'),
        targetEntity: sanitizedWriteData.targetEntity ? String(sanitizedWriteData.targetEntity) : undefined,
        targetId: sanitizedWriteData.targetId ? String(sanitizedWriteData.targetId) : undefined,
        amount: sanitizedWriteData.amount !== undefined ? Number(sanitizedWriteData.amount) : undefined,
      });
    } else {
      const writeKeys = Object.keys(sanitizedWriteData).filter((k) => isValidSqlIdentifier(k));
      const serializeVal = (k: string) => {
        const v = sanitizedWriteData[k];
        return typeof v === 'object' && v !== null ? JSON.stringify(v) : v;
      };
      if (sanitizedWriteData.id !== undefined) {
        let rowExists = Boolean(existingRow);
        if (!rowExists) {
          const [chk]: any = await conn.query(
            `SELECT \`id\` FROM \`${safeTable}\` WHERE \`id\` = ? LIMIT 1`,
            [sanitizedWriteData.id]
          );
          rowExists = Boolean(chk?.[0]);
        }
        if (rowExists) {
          const updateKeys = writeKeys.filter((k) => k !== 'id');
          if (updateKeys.length > 0) {
            const setClause = updateKeys.map((k) => `\`${k}\` = ?`).join(', ');
            await conn.query(
              `UPDATE \`${safeTable}\` SET ${setClause} WHERE \`id\` = ?`,
              [...updateKeys.map(serializeVal), sanitizedWriteData.id]
            );
          }
        } else {
          const placeholders = writeKeys.map(() => '?').join(', ');
          await conn.query(
            `INSERT INTO \`${safeTable}\` (\`${writeKeys.join('`, `')}\`) VALUES (${placeholders})`,
            writeKeys.map(serializeVal)
          );
        }
      } else {
        const placeholders = writeKeys.map(() => '?').join(', ');
        await conn.query(
          `INSERT INTO \`${safeTable}\` (\`${writeKeys.join('`, `')}\`) VALUES (${placeholders})`,
          writeKeys.map(serializeVal)
        );
      }
    }

    await conn.end();
    conn = null;
    return res.json({ success: true, message: `Successfully synced mutation to MySQL table "${safeTable}"` });
  } catch (err: any) {
    if (conn) {
      try { await conn.end(); } catch {}
    }
    if (err?.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({
        success: false,
        code: 'SCHEMA_TABLE_MISSING',
        error: `Required table "${table}" does not exist. Failing closed instead of skipping branch/ownership validation.`,
      });
    }
    const isConnRefused = ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'PROTOCOL_CONNECTION_LOST'].includes(err?.code);
    if (isConnRefused) {
      return res.json({ success: false, bufferedLocally: true, isUnreachable: true, error: formatMySqlError(err, config), code: err?.code });
    }
    return res.status(400).json({ success: false, error: formatMySqlError(err, config), code: err?.code });
  }
});

// 4. Restricted public-catalog fetch only (all broad sensitive/financial/PII/audit/staff table reads are BLOCKED)
app.post('/api/db/mysql/fetch-table', apiRateLimiter, async (req, res) => {
  const activeProvider = enforceBackendExclusivity(res, 'mysql');
  if (!activeProvider) return;
  const reqSession = extractRequestSession(req);
  const { table, config: userConfig } = req.body || {};

  if (!table || !isValidSqlIdentifier(table)) {
    return res.status(400).json({ success: false, error: 'Invalid or disallowed table identifier' });
  }

  // Enforce broad-read restriction early before even touching MySQL if user isn't claiming guest read
  const preReadCheck = authorizeMySqlOperation({
    table,
    operation: 'READ',
    auth: toMySqlAuthContext(reqSession),
  });
  if (
    !preReadCheck.allowed &&
    (preReadCheck.code === 'BROAD_TABLE_READ_DISABLED' ||
      preReadCheck.code === 'CREDENTIAL_ISOLATED' ||
      preReadCheck.code === 'DISALLOWED_TABLE')
  ) {
    return res.status(preReadCheck.statusCode).json({
      success: false,
      data: [],
      code: preReadCheck.code,
      error: preReadCheck.reason,
    });
  }

  const cfgCheck = resolveMysqlConfigForRequest(userConfig, { authRole: reqSession?.role });
  if (!cfgCheck.allowed || !cfgCheck.config) {
    return res.status(cfgCheck.statusCode || 403).json({
      success: false,
      data: [],
      code: cfgCheck.code || 'CLIENT_MYSQL_CONFIG_FORBIDDEN',
      error: cfgCheck.error,
    });
  }
  const config = cfgCheck.config;

  let conn: mysql.Connection | null = null;
  try {
    conn = await openPinnedMySqlConnection(config);

    const resolvedAuth = await resolveMySqlAuthContext(conn, reqSession);
    if (resolvedAuth.authErrorStatus) {
      await conn.end();
      conn = null;
      return res.status(resolvedAuth.authErrorStatus).json({
        success: false,
        data: [],
        code: resolvedAuth.authErrorCode || 'UNAUTHORIZED',
        error: resolvedAuth.authErrorReason || 'Session revoked or deactivated.',
      });
    }

    const readCheck = authorizeMySqlOperation({
      table,
      operation: 'READ',
      auth: resolvedAuth,
    });
    if (!readCheck.allowed) {
      await conn.end();
      conn = null;
      return res.status(readCheck.statusCode).json({
        success: false,
        data: [],
        code: readCheck.code,
        error: readCheck.reason,
      });
    }

    const safeTable = normalizeMysqlTableName(table);
    const [rows]: any = await conn.query(`SELECT * FROM \`${safeTable}\` LIMIT 1000`);
    await conn.end();
    conn = null;

    const callerBranch =
      typeof resolvedAuth.assignedLocationId === 'string'
        ? resolvedAuth.assignedLocationId.trim()
        : '';
    const isGlobalReader =
      resolvedAuth.role === 'super_admin' ||
      ((resolvedAuth.role === 'accountant' || resolvedAuth.role === 'auditor') &&
        callerBranch === 'all');
    const branchScopedFetchTables = new Set(['fabrics', 'fabric_remnants', 'warehouse_locations']);

    const parsed = rows
      .filter((row: any) => {
        if (isGlobalReader || !branchScopedFetchTables.has(safeTable)) return true;
        if (!callerBranch) return false;
        const rowBranch = String(row?.locationId || row?.branchId || '').trim();
        if (!rowBranch || rowBranch === 'all') return true;
        return rowBranch === callerBranch;
      })
      .map((row: any) => {
      const copy = { ...row };
      for (const k of Object.keys(copy)) {
        if (typeof copy[k] === 'string' && (copy[k].startsWith('{') || copy[k].startsWith('['))) {
          try {
            copy[k] = JSON.parse(copy[k]);
          } catch {}
        }
      }
      if (safeTable === 'staff_users') return sanitizeStaffRecordForRead(copy);
      if (safeTable === 'store_settings') return sanitizePublicSettingsRow(copy);
      if (safeTable === 'fabrics') {
        const canSeeCostAndSupplier = [
          'super_admin',
          'branch_admin',
          'store_manager',
          'inventory_manager',
          'accountant',
          'auditor',
          'wholesale_manager',
        ].includes(resolvedAuth.role);
        const restrictBranchStock =
          callerBranch && callerBranch !== 'all' && !isGlobalReader;
        const projectStockMap = (stockObj: any): Record<string, number> => {
          if (!stockObj || typeof stockObj !== 'object') return {};
          if (!restrictBranchStock) return { ...stockObj };
          return stockObj[callerBranch] !== undefined
            ? { [callerBranch]: Number(stockObj[callerBranch]) }
            : {};
        };
        if (copy.stockByLocation && typeof copy.stockByLocation === 'object') {
          copy.stockByLocation = projectStockMap(copy.stockByLocation);
        }
        const scrubVariant = (v: any) => {
          if (!v || typeof v !== 'object') return v;
          const vCopy = { ...v };
          if (vCopy.stockByLocation) vCopy.stockByLocation = projectStockMap(vCopy.stockByLocation);
          if (!canSeeCostAndSupplier) {
            delete vCopy.costPrice;
            delete vCopy.purchaseCost;
            delete vCopy.wholesalePrice;
            delete vCopy.supplierId;
            delete vCopy.supplierName;
            delete vCopy.purchaseBillRef;
            delete vCopy.marginPercent;
          }
          return vCopy;
        };
        if (Array.isArray(copy.variants)) copy.variants = copy.variants.map(scrubVariant);
        if (Array.isArray(copy.barcodePriceVariants)) {
          copy.barcodePriceVariants = copy.barcodePriceVariants.map(scrubVariant);
        }
        if (!canSeeCostAndSupplier) {
          delete copy.costPrice;
          delete copy.avgUnitCost;
          delete copy.purchaseCost;
          delete copy.purchasePrice;
          delete copy.lastPurchasePrice;
          delete copy.landedCost;
          delete copy.unitCost;
          delete copy.wholesalePrice;
          delete copy.minWholesaleQty;
          delete copy.supplierId;
          delete copy.supplier;
          delete copy.supplierName;
          delete copy.vendorCode;
          delete copy.millContact;
          delete copy.purchaseBillRef;
          delete copy.sourcingNotes;
          delete copy.sourcingInfo;
          delete copy.marginPercent;
          delete copy.totalValuation;
          delete copy.valuation;
        }
      }
      return copy;
    });

    return res.json({ success: true, data: parsed });
  } catch (err: any) {
    if (conn) {
      try { await conn.end(); } catch {}
    }
    if (err?.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({
        success: false,
        code: 'SCHEMA_TABLE_MISSING',
        data: [],
        error: `Required table "${table}" does not exist. Failing closed instead of returning empty data.`,
      });
    }
    const isConnRefused = ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'PROTOCOL_CONNECTION_LOST'].includes(err?.code);
    if (isConnRefused) {
      return res.json({ success: false, data: [], isUnreachable: true, error: formatMySqlError(err, config), code: err?.code });
    }
    return res.status(400).json({ success: false, error: formatMySqlError(err, config), code: err?.code });
  }
});

// 4b. Super Admin operational wipe endpoint (preserves store_settings, locations, and active super admin)
app.post('/api/db/mysql/wipe-operational', apiRateLimiter, async (req, res) => {
  const activeProvider = enforceBackendExclusivity(res, 'mysql');
  if (!activeProvider) return;
  const reqSession = extractRequestSession(req);
  if (!reqSession) {
    return res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      error: 'Verified Super Admin session required for operational wipe.',
    });
  }

  const { preserveStaffId, config: userConfig } = req.body || {};
  const cfgCheck = resolveMysqlConfigForRequest(userConfig, { authRole: reqSession.role });
  if (!cfgCheck.allowed || !cfgCheck.config) {
    return res.status(cfgCheck.statusCode || 403).json({
      success: false,
      code: cfgCheck.code || 'CLIENT_MYSQL_CONFIG_FORBIDDEN',
      error: cfgCheck.error,
    });
  }
  const config = cfgCheck.config;

  let conn: mysql.Connection | null = null;
  try {
    conn = await openPinnedMySqlConnection(config);

    const resolvedAuth = await resolveMySqlAuthContext(conn, reqSession);
    if (resolvedAuth.authErrorStatus) {
      await conn.end();
      conn = null;
      return res.status(resolvedAuth.authErrorStatus).json({
        success: false,
        code: resolvedAuth.authErrorCode || 'UNAUTHORIZED',
        error: resolvedAuth.authErrorReason || 'Session revoked or account disabled.',
      });
    }

    const wipeDecision = authorizeMySqlOperation({
      table: 'store_settings',
      operation: 'WIPE',
      auth: resolvedAuth,
    });
    if (!wipeDecision.allowed) {
      await conn.end();
      conn = null;
      return res.status(wipeDecision.statusCode).json({
        success: false,
        code: wipeDecision.code,
        error: wipeDecision.reason,
      });
    }

    let deletedTables = 0;
    for (const tbl of OPERATIONAL_WIPE_MYSQL_TABLES) {
      try {
        await conn.query(`DELETE FROM \`${tbl}\``);
        deletedTables += 1;
      } catch (err: any) {
        if (err?.code !== 'ER_NO_SUCH_TABLE') {
          throw err;
        }
      }
    }

    const keepId = String(preserveStaffId || resolvedAuth.staffId || 'usr_superadmin');
    try {
      await conn.query('DELETE FROM `staff_users` WHERE id <> ? AND id <> ?', [keepId, 'usr_superadmin']);
    } catch (err: any) {
      if (err?.code !== 'ER_NO_SUCH_TABLE') {
        throw err;
      }
    }

    try {
      await sealMySqlBootstrapState(conn, resolvedAuth.staffId || 'usr_superadmin');
    } catch {}

    await conn.end();
    conn = null;
    return res.json({
      success: true,
      deletedCount: deletedTables,
      message: `Operational MySQL tables cleared (${deletedTables} collections wiped; store_settings & locations preserved).`,
    });
  } catch (err: any) {
    if (conn) {
      try { await conn.end(); } catch {}
    }
    return res.status(400).json({ success: false, error: formatMySqlError(err, config), code: err?.code });
  }
});

// 5. Insecure legacy GET endpoint: Strictly forbidden
app.get('/api/db/mysql/:table', (_req, res) => {
  res.status(403).json({
    error: 'Forbidden: Passing database queries or credentials via GET query parameters is prohibited by security policy.',
  });
});

// Mount Vite or serve static files
async function startServer() {
  const startupValidation = validateProductionStartupConfig(process.env, {
    firebaseConfigured: getFirebaseProjectConfig().configured,
  });
  if (!startupValidation.valid) {
    console.error('[Textile POS Server] Startup configuration validation report:');
    for (const errMsg of startupValidation.errors) {
      console.error('  -', errMsg);
    }
    const authorityCheck = readPersistedBackendAuthorityDetailed();
    const credCheck = readEncryptedMysqlCredentialsDetailed({ env: process.env });
    const isFirstRun =
      authorityCheck.status === 'missing' &&
      credCheck.status === 'missing' &&
      !getFirebaseProjectConfig().configured &&
      !isMysqlServerEnvConfigured(process.env) &&
      !hasPersistedEncryptedMysqlCredentials({ env: process.env });
    if (isProd && !isFirstRun) {
      process.exit(1);
    }
  }
  for (const warnMsg of startupValidation.warnings) {
    console.warn('[Textile POS Server] Config warning:', warnMsg);
  }

  app.use('/api/*', (_req, res) => {
    return res.status(404).json({
      success: false,
      code: 'API_ROUTE_NOT_FOUND',
      error: 'API endpoint not found.',
    });
  });

  // Ensure unexpected middleware/body-parser errors on /api/* ALWAYS respond with JSON, never HTML.
  app.use(
    '/api',
    (err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (res.headersSent) {
        return next(err);
      }
      const status =
        typeof err?.status === 'number' && err.status >= 400 && err.status < 600
          ? err.status
          : typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
          ? err.statusCode
          : 500;
      const isPayloadError = err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large';
      return res.status(status).json({
        success: false,
        code: isPayloadError ? 'INVALID_REQUEST_PAYLOAD' : 'INTERNAL_API_ERROR',
        error: isPayloadError
          ? err?.type === 'entity.too.large'
            ? 'Request payload exceeds the server size limit.'
            : 'Invalid JSON request payload.'
          : sanitizeServerErrorMessage(err, 'An unexpected server error occurred.'),
      });
    }
  );

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const serverDir = path.dirname(fileURLToPath(import.meta.url));
    const distPath = path.resolve(serverDir, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Textile POS Server] Hardened full-stack server running on port ${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[Textile POS Server] Unhandled promise rejection:', reason);
});

startServer();
