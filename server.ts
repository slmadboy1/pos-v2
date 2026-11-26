import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import mysql from 'mysql2/promise';

import crypto from 'crypto';
import os from 'os';
import {
  authorizeMySqlOperation,
  isDangerousMigrationSql,
  isValidSqlIdentifier,
  normalizeMysqlTableName,
  OPERATIONAL_WIPE_MYSQL_TABLES,
  sanitizeStaffRecordForRead,
  VALID_STAFF_ROLES,
  MySqlAuthContext,
} from './src/utils/mysqlSecurityPolicy';
import {
  extractErpSessionFromRequest,
  parseCookies,
  setSessionCookie,
  toMySqlAuthContext,
  verifyMySqlStaffCredential,
} from './src/server/erpAuth';
import { registerErpServerRoutes } from './src/server/erpRoutes';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// -------------------------------------------------------------
// Cryptographic Terminal Session Engine (Mirrors Firestore /terminalSessions)
// -------------------------------------------------------------
function loadOrCreateSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  const secretFile = path.join(os.tmpdir(), '.textile_pos_session_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SIGNING_SECRET = loadOrCreateSessionSecret();
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

interface SignedTerminalTokenPayload {
  staffId: string;
  username: string;
  role: string;
  assignedLocationId?: string;
  iat: number;
  exp: number;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

function signTerminalSessionToken(payload: Omit<SignedTerminalTokenPayload, 'iat' | 'exp'>): string {
  const now = Date.now();
  const fullPayload: SignedTerminalTokenPayload = {
    ...payload,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encodedBody = base64UrlEncode(JSON.stringify(fullPayload));
  const sig = crypto.createHmac('sha256', SESSION_SIGNING_SECRET).update(encodedBody).digest('hex');
  return `${encodedBody}.${sig}`;
}

function extractRequestAuth(req: express.Request): MySqlAuthContext {
  const session = extractErpSessionFromRequest(req, SESSION_SIGNING_SECRET);
  if (session) {
    return toMySqlAuthContext(session);
  }
  const authHeader = String(req.headers['authorization'] || '');
  const altHeader = String(req.headers['x-terminal-session'] || '');
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : altHeader.trim() || cookies['razt_erp_session'] || '';

  if (!rawToken || !rawToken.includes('.')) {
    return { authenticated: false, role: 'guest' };
  }

  const [encodedBody, providedSig] = rawToken.split('.');
  if (!encodedBody || !providedSig) {
    return { authenticated: false, role: 'guest' };
  }

  try {
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SIGNING_SECRET)
      .update(encodedBody)
      .digest('hex');
    const a = Buffer.from(providedSig, 'hex');
    const b = Buffer.from(expectedSig, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { authenticated: false, role: 'guest' };
    }
    const parsed = JSON.parse(base64UrlDecode(encodedBody)) as SignedTerminalTokenPayload;
    if (!parsed || !parsed.staffId || !parsed.role || Date.now() > Number(parsed.exp || 0)) {
      return { authenticated: false, role: 'guest' };
    }
    return {
      authenticated: true,
      staffId: String(parsed.staffId),
      role: String(parsed.role),
    };
  } catch {
    return { authenticated: false, role: 'guest' };
  }
}

async function resolveMySqlAuthContext(
  conn: mysql.Connection | null,
  reqAuth: MySqlAuthContext
): Promise<MySqlAuthContext> {
  if (!conn) {
    return reqAuth;
  }

  try {
    const [countRows]: any = await conn.query('SELECT COUNT(*) AS cnt FROM `staff_users`');
    const totalStaff = Number(countRows?.[0]?.cnt || 0);
    if (totalStaff === 0) {
      return { ...reqAuth, isBootstrapMode: true };
    }

    if (!reqAuth.authenticated || !reqAuth.staffId) {
      return { authenticated: false, role: 'guest', isBootstrapMode: false };
    }

    const [staffRows]: any = await conn.query(
      'SELECT id, role, active FROM `staff_users` WHERE id = ? LIMIT 1',
      [reqAuth.staffId]
    );
    const dbUser = staffRows?.[0];
    if (!dbUser) {
      // Allow freshly bootstrapped session until staff row sync completes only if role isn't tampered; otherwise deny
      return { authenticated: false, role: 'guest', isBootstrapMode: false };
    }
    if (dbUser.active === 0 || dbUser.active === false) {
      return { authenticated: false, role: 'guest', isBootstrapMode: false };
    }
    return {
      authenticated: true,
      staffId: String(dbUser.id),
      role: String(dbUser.role),
      isBootstrapMode: false,
    };
  } catch (err: any) {
    // If staff_users table hasn't been created yet, database is in initial bootstrap state (mirrors firestore.rules)
    if (err?.code === 'ER_NO_SUCH_TABLE' || err?.code === 'ER_BAD_DB_ERROR') {
      return { ...reqAuth, isBootstrapMode: true };
    }
    return reqAuth;
  }
}

// Security: Disable x-powered-by header (OWASP A05: Security Misconfiguration)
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

// JSON body parser with bounded payload limits (OWASP A04: Insecure Design & DoS prevention)
app.use(express.json({ limit: '25mb' }));

// -------------------------------------------------------------
// Rate Limiting Firewall for Sensitive API Endpoints (OWASP A07)
// -------------------------------------------------------------
interface RateLimitRecord {
  count: number;
  resetTime: number;
}
const rateLimitMap = new Map<string, RateLimitRecord>();
const RATE_LIMIT_MAX = 60; // Max 60 DB/auth operations per minute per IP
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

function apiRateLimiter(req: express.Request, res: express.Response, next: express.NextFunction) {
  const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const record = rateLimitMap.get(clientIp);

  if (!record || now > record.resetTime) {
    rateLimitMap.set(clientIp, { count: 1, resetTime: now + RATE_LIMIT_WINDOW_MS });
    return next();
  }

  if (record.count >= RATE_LIMIT_MAX) {
    const retryAfterSec = Math.ceil((record.resetTime - now) / 1000);
    res.setHeader('Retry-After', retryAfterSec);
    return res.status(429).json({
      success: false,
      error: `Security Rate Limit Exceeded: Too many database requests. Please wait ${retryAfterSec} seconds.`,
      code: 'RATE_LIMIT_EXCEEDED',
    });
  }

  record.count += 1;
  next();
}

// -------------------------------------------------------------
// SSRF (Server-Side Request Forgery) & Host Firewall (OWASP A10)
// -------------------------------------------------------------
function isPrivateOrRestrictedHost(host: string, port: number): string | null {
  const h = (host || '').toLowerCase().trim();

  // 1. Loopback addresses
  if (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '[::1]' ||
    h.startsWith('127.') ||
    h === 'ip6-localhost' ||
    h === 'ip6-loopback'
  ) {
    return `Access to loopback interface "${host}" is restricted. Remote web applications cannot connect to local container loopbacks. If running MySQL locally on your PC, tunnel port 3306 with ngrok or use a cloud database.`;
  }

  // 2. Cloud Instance Metadata & Link-Local addresses (AWS, GCP, Azure, DigitalOcean)
  if (
    h === '169.254.169.254' ||
    h.startsWith('169.254.') ||
    h.includes('metadata.google.internal') ||
    h.includes('instance-data') ||
    h.includes('169.254')
  ) {
    return 'CRITICAL SECURITY: Connection to cloud instance metadata and link-local addresses is strictly blocked.';
  }

  // 3. Private RFC 1918 subnets (prevent internal network scanning)
  const isPrivateIpv4 =
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(h) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(h) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(h);

  if (isPrivateIpv4) {
    return `Connection to private internal network range "${host}" is blocked by security policy. Provide a public or tunneled database host.`;
  }

  // 4. Restricted free hosting providers known to block remote 3306
  if (
    h.includes('infinityfree.com') ||
    h.includes('epizy.com') ||
    h.includes('byetcluster') ||
    h.includes('rf.gd') ||
    h.includes('000webhost')
  ) {
    return 'InfinityFree Free Hosting strictly blocks external remote connections to port 3306 (they only allow internal PHP scripts running on their own servers). Remote web apps cannot open TCP connections to sql*.infinityfree.com.\n\nTo import your data into your InfinityFree MySQL database:\n1. Click "Download MySQL .SQL Dump" (or "Copy SQL") in the Migration tab.\n2. Open phpMyAdmin in your InfinityFree VistaPanel.\n3. Click your database name in the left sidebar.\n4. Click "Import" at the top and upload the .sql file.';
  }

  // 5. Port Boundary Validation: Disallow sensitive service ports
  const forbiddenPorts = [20, 21, 22, 23, 25, 53, 80, 443, 110, 143, 445, 2375, 5000, 8080, 8443, 9200];
  if (forbiddenPorts.includes(port)) {
    return `Port ${port} is reserved for non-database protocols and cannot be accessed.`;
  }

  if (port < 1024 || port > 65535) {
    return `Invalid database port: ${port}. Port must be between 1024 and 65535.`;
  }

  return null;
}

// Helper to create MySQL connection from request config or server env defaults
function getMysqlConfig(bodyConfig: any) {
  const host = bodyConfig?.host || process.env.MYSQL_HOST || 'textile-pos-db';
  const port = Number(bodyConfig?.port || process.env.MYSQL_PORT || 3306);
  const database = bodyConfig?.databaseName || process.env.MYSQL_DATABASE || 'textile_pos_erp';
  return {
    host,
    port,
    user: bodyConfig?.username || process.env.MYSQL_USER || 'root',
    password: bodyConfig?.password || process.env.MYSQL_PASSWORD || '',
    database,
    ssl: bodyConfig?.sslMode ? { rejectUnauthorized: false } : undefined,
    connectTimeout: 5000,
  };
}

function formatMySqlError(err: any, config: any): string {
  if (err.code === 'EAI_AGAIN' || err.code === 'ENOTFOUND') {
    return `Cannot resolve host "${config.host}". The hostname does not exist on the public internet or DNS lookup timed out.`;
  }
  if (err.code === 'ETIMEDOUT') {
    return `Connection to ${config.host}:${config.port} timed out after 5 seconds. The host may be behind a firewall blocking port ${config.port}, or external remote MySQL access is disabled.`;
  }
  if (err.code === 'ECONNREFUSED') {
    return `Connection refused at ${config.host}:${config.port}. Ensure your MySQL server (mysqld/MariaDB/XAMPP/WAMP) is running and accessible on this port.`;
  }
  if (err.code === 'ER_ACCESS_DENIED_ERROR') {
    return `Access denied for user "${config.user}". Please verify username and password.`;
  }
  if (err.code === 'ER_DBACCESS_DENIED_ERROR') {
    return `Access denied for user "${config.user}" to database "${config.database}". Verify database permissions.`;
  }
  return err.message || 'MySQL database error occurred';
}

// -------------------------------------------------------------
// Auth Session Endpoint (Cryptographic Terminal Role Verification)
// -------------------------------------------------------------
app.post('/api/auth/terminal-session', apiRateLimiter, async (req, res) => {
  try {
    const { staffId, username, role, assignedLocationId, password, pin, config: userConfig } = req.body || {};
    if (!staffId || typeof staffId !== 'string' || !role || !VALID_STAFF_ROLES.includes(role)) {
      return res.status(400).json({ success: false, error: 'Valid staffId and recognized RBAC role required.' });
    }

    let authoritativeRole = String(role);
    let authoritativeLocation = assignedLocationId ? String(assignedLocationId) : 'all';

    // Anti-Spoofing: If live MySQL is configured and reachable with staff_users, verify credentials & role against DB truth
    if (userConfig?.activeProvider === 'mysql' && userConfig?.host && !isPrivateOrRestrictedHost(userConfig.host, Number(userConfig.port || 3306))) {
      const cfg = getMysqlConfig(userConfig);
      let conn: mysql.Connection | null = null;
      try {
        conn = await mysql.createConnection({ ...cfg, connectTimeout: 3000 });
        const [countRows]: any = await conn.query('SELECT COUNT(*) AS cnt FROM `staff_users`');
        const totalStaff = Number(countRows?.[0]?.cnt || 0);

        if (totalStaff > 0) {
          if (password || pin) {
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
            authoritativeRole = credCheck.user.role;
            authoritativeLocation = credCheck.user.assignedLocationId;
          } else {
            // Require existing signed session or active DB row verification
            const existingSession = extractErpSessionFromRequest(req, SESSION_SIGNING_SECRET);
            if (!existingSession || (existingSession.staffId !== staffId && existingSession.role !== 'super_admin')) {
              const [rows]: any = await conn.query(
                'SELECT id, role, active, assignedLocationId FROM `staff_users` WHERE id = ? LIMIT 1',
                [staffId]
              );
              const dbUser = rows?.[0];
              if (dbUser) {
                if (dbUser.active === 0 || dbUser.active === false) {
                  await conn.end();
                  return res.status(403).json({ success: false, code: 'ACCOUNT_DEACTIVATED', error: 'Staff account is deactivated.' });
                }
                authoritativeRole = String(dbUser.role);
                authoritativeLocation = dbUser.assignedLocationId ? String(dbUser.assignedLocationId) : authoritativeLocation;
              } else {
                await conn.end();
                return res.status(401).json({ success: false, error: 'Unrecognized staff user for MySQL terminal session.' });
              }
            } else {
              const [rows]: any = await conn.query(
                'SELECT id, role, active, assignedLocationId FROM `staff_users` WHERE id = ? LIMIT 1',
                [staffId]
              );
              const dbUser = rows?.[0];
              if (dbUser) {
                if (dbUser.active === 0 || dbUser.active === false) {
                  await conn.end();
                  return res.status(403).json({ success: false, code: 'ACCOUNT_DEACTIVATED', error: 'Staff account is deactivated.' });
                }
                authoritativeRole = String(dbUser.role);
                authoritativeLocation = dbUser.assignedLocationId ? String(dbUser.assignedLocationId) : authoritativeLocation;
              }
            }
          }
        }
        await conn.end();
      } catch {
        if (conn) {
          try { await conn.end(); } catch {}
        }
      }
    }

    const token = signTerminalSessionToken({
      staffId: String(staffId),
      username: String(username || staffId),
      role: authoritativeRole,
      assignedLocationId: authoritativeLocation,
    });
    setSessionCookie(res, token);

    return res.json({
      success: true,
      token,
      role: authoritativeRole,
      assignedLocationId: authoritativeLocation,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Session minting failed' });
  }
});

registerErpServerRoutes({
  app,
  signingSecret: SESSION_SIGNING_SECRET,
  apiRateLimiter,
  getMysqlConfig,
  isPrivateOrRestrictedHost,
  formatMySqlError,
});

// -------------------------------------------------------------
// Database Endpoints with Strict RBAC + Security Checks
// -------------------------------------------------------------

// 1. Test live MySQL connection (Requires Staff or Bootstrap Mode)
app.post('/api/db/mysql/test', apiRateLimiter, async (req, res) => {
  const reqAuth = extractRequestAuth(req);
  const config = getMysqlConfig(req.body);

  if (!isValidSqlIdentifier(config.database)) {
    return res.status(400).json({ success: false, error: 'Invalid database name identifier.' });
  }

  const firewallViolation = isPrivateOrRestrictedHost(config.host, config.port);
  if (firewallViolation) {
    return res.status(400).json({
      success: false,
      error: firewallViolation,
      isRestrictedHost: true,
    });
  }

  let conn: mysql.Connection | null = null;
  try {
    conn = await mysql.createConnection({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      ssl: config.ssl,
      connectTimeout: 5000,
    });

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
      const resolvedAuth = await resolveMySqlAuthContext(conn, reqAuth);
      const authCheck = authorizeMySqlOperation({ table: 'store_settings', operation: 'READ', auth: resolvedAuth });
      if (!authCheck.allowed && !resolvedAuth.isBootstrapMode && !resolvedAuth.authenticated) {
        await conn.end();
        return res.status(401).json({ success: false, code: 'RBAC_FORBIDDEN', error: 'Verified staff session required to probe database.' });
      }
    }

    await conn.end();
    conn = null;

    res.json({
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
    res.status(400).json({
      success: false,
      error: formatMySqlError(err, config),
      code: err.code,
    });
  }
});

// 2. Direct migration: create tables & sync records (Super Admin OR Bootstrap Mode ONLY)
app.post('/api/db/mysql/migrate-now', apiRateLimiter, async (req, res) => {
  const reqAuth = extractRequestAuth(req);
  const { sql, config: userConfig } = req.body || {};
  const config = getMysqlConfig(userConfig);

  if (!isValidSqlIdentifier(config.database)) {
    return res.status(400).json({ success: false, error: 'Invalid database name identifier.' });
  }

  const firewallViolation = isPrivateOrRestrictedHost(config.host, config.port);
  if (firewallViolation) {
    return res.status(400).json({
      success: false,
      error: firewallViolation,
      isRestrictedHost: true,
    });
  }

  if (!sql || typeof sql !== 'string') {
    return res.status(400).json({ success: false, error: 'No SQL script provided for migration' });
  }

  const dangerousKeyword = isDangerousMigrationSql(sql);
  if (dangerousKeyword) {
    return res.status(403).json({
      success: false,
      error: `Security Alert: SQL contains restricted statement "${dangerousKeyword}". Operation denied.`,
    });
  }

  let conn: mysql.Connection | null = null;
  try {
    try {
      conn = await mysql.createConnection({
        host: config.host,
        port: config.port,
        user: config.user,
        password: config.password,
        database: config.database,
        ssl: config.ssl,
        multipleStatements: true,
        connectTimeout: 6000,
      });
    } catch (directErr: any) {
      if (directErr.code === 'ER_BAD_DB_ERROR') {
        conn = await mysql.createConnection({
          host: config.host,
          port: config.port,
          user: config.user,
          password: config.password,
          ssl: config.ssl,
          multipleStatements: true,
          connectTimeout: 6000,
        });
        await conn.query(`CREATE DATABASE IF NOT EXISTS \`${config.database}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
        await conn.query(`USE \`${config.database}\``);
      } else {
        throw directErr;
      }
    }

    const resolvedAuth = await resolveMySqlAuthContext(conn, reqAuth);
    const migDecision = authorizeMySqlOperation({ table: 'store_settings', operation: 'MIGRATE', auth: resolvedAuth });
    if (!migDecision.allowed) {
      await conn.end();
      conn = null;
      return res.status(migDecision.statusCode).json({
        success: false,
        code: migDecision.code,
        error: migDecision.reason,
      });
    }

    // Execute the migration SQL script
    await conn.query(sql);

    // Verify created tables
    const [tables]: any = await conn.query('SHOW TABLES');
    await conn.end();
    conn = null;

    const tableNames = tables.map((t: any) => Object.values(t)[0]);

    res.json({
      success: true,
      message: `Direct migration complete! Database "${config.database}" now contains ${tableNames.length} tables.`,
      tables: tableNames,
    });
  } catch (err: any) {
    if (conn) {
      try { await conn.end(); } catch {}
    }
    const isConnRefused = ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'PROTOCOL_CONNECTION_LOST'].includes(err.code);
    res.status(400).json({
      success: false,
      isUnreachable: isConnRefused,
      error: formatMySqlError(err, config),
      code: err.code,
    });
  }
});

// 3. Live mutation endpoint: enforces Firestore-level RBAC + field integrity BEFORE executing SQL
app.post('/api/db/mysql/mutate', apiRateLimiter, async (req, res) => {
  const reqAuth = extractRequestAuth(req);
  const { table, operation, data, config: userConfig } = req.body || {};
  const config = getMysqlConfig(userConfig);

  const firewallViolation = isPrivateOrRestrictedHost(config.host, config.port);
  if (firewallViolation) {
    return res.status(400).json({ success: false, error: firewallViolation });
  }

  // Validate table name identifier
  if (!table || !isValidSqlIdentifier(table)) {
    return res.status(400).json({ success: false, error: 'Invalid or disallowed table identifier' });
  }

  if (!data || typeof data !== 'object') {
    return res.status(400).json({ success: false, error: 'Valid mutation data object required' });
  }

  // Validate each column name against injection
  const keys = Object.keys(data);
  for (const k of keys) {
    if (!isValidSqlIdentifier(k)) {
      return res.status(400).json({ success: false, error: `Invalid column identifier: "${k}"` });
    }
  }

  const normalizedOp: 'INSERT' | 'UPDATE' | 'DELETE' =
    operation === 'DELETE' ? 'DELETE' : operation === 'UPDATE' ? 'UPDATE' : 'INSERT';

  // Fast pre-connection RBAC & schema guard (blocks unauthenticated/invalid payloads before touching DB)
  const preCheck = authorizeMySqlOperation({
    table,
    operation: normalizedOp,
    data,
    auth: reqAuth,
  });
  if (!preCheck.allowed && reqAuth.authenticated) {
    return res.status(preCheck.statusCode).json({
      success: false,
      code: preCheck.code,
      error: preCheck.reason,
    });
  }

  let conn: mysql.Connection | null = null;
  try {
    conn = await mysql.createConnection({
      ...config,
      connectTimeout: 5000,
    });

    // Authoritative DB-backed RBAC resolution (checks active staff_users row or Bootstrap Mode)
    const resolvedAuth = await resolveMySqlAuthContext(conn, reqAuth);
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
      normalizedOp === 'UPDATE' &&
      data.id &&
      (safeTable === 'return_vouchers' || safeTable === 'system_alerts' || safeTable === 'staff_users')
    ) {
      try {
        const [rows]: any = await conn.query(`SELECT * FROM \`${safeTable}\` WHERE id = ? LIMIT 1`, [data.id]);
        existingRow = rows?.[0] || null;
      } catch {}
    }

    // Re-check immutability constraints when existingRow is present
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

    // Never overwrite real staff credentials with masked read sentinels ([SECURED_...])
    const sanitizedWriteData: Record<string, any> = { ...data };
    if (safeTable === 'staff_users' && existingRow) {
      if (typeof sanitizedWriteData.password === 'string' && sanitizedWriteData.password.startsWith('[SECURED_')) {
        sanitizedWriteData.password = existingRow.password ?? '';
      }
      if (typeof sanitizedWriteData.pin === 'string' && sanitizedWriteData.pin.startsWith('[SECURED_')) {
        sanitizedWriteData.pin = existingRow.pin ?? '';
      }
    }

    if (normalizedOp === 'DELETE' && sanitizedWriteData.id) {
      await conn.query(`DELETE FROM \`${safeTable}\` WHERE id = ?`, [sanitizedWriteData.id]);
    } else {
      const values = keys.map((k) => {
        const v = sanitizedWriteData[k];
        return typeof v === 'object' && v !== null ? JSON.stringify(v) : v;
      });
      const placeholders = keys.map(() => '?').join(', ');
      const query = `REPLACE INTO \`${safeTable}\` (\`${keys.join('`, `')}\`) VALUES (${placeholders})`;
      await conn.query(query, values);
    }

    await conn.end();
    conn = null;
    res.json({ success: true, message: `Successfully synced mutation to MySQL table "${safeTable}"` });
  } catch (err: any) {
    if (conn) {
      try { await conn.end(); } catch {}
    }
    const isConnRefused = ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'PROTOCOL_CONNECTION_LOST'].includes(err.code);
    if (isConnRefused) {
      return res.json({ success: false, bufferedLocally: true, isUnreachable: true, error: formatMySqlError(err, config), code: err.code });
    }
    res.status(400).json({ success: false, error: formatMySqlError(err, config), code: err.code });
  }
});

// 4. Fetch table records from MySQL via POST with strict RBAC & identifier check
app.post('/api/db/mysql/fetch-table', apiRateLimiter, async (req, res) => {
  const reqAuth = extractRequestAuth(req);
  const { table, config: userConfig } = req.body || {};
  const config = getMysqlConfig(userConfig);

  const firewallViolation = isPrivateOrRestrictedHost(config.host, config.port);
  if (firewallViolation) {
    return res.json({ success: false, data: [], error: firewallViolation, isRestrictedHost: true });
  }

  if (!table || !isValidSqlIdentifier(table)) {
    return res.status(400).json({ success: false, error: 'Invalid or disallowed table identifier' });
  }

  let conn: mysql.Connection | null = null;
  try {
    conn = await mysql.createConnection({
      ...config,
      connectTimeout: 5000,
    });

    const resolvedAuth = await resolveMySqlAuthContext(conn, reqAuth);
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

    // Parse JSON columns and redact staff credentials on READ (parity with Firestore sanitizeStaffForCloud)
    const parsed = rows.map((row: any) => {
      const copy = { ...row };
      for (const k of Object.keys(copy)) {
        if (typeof copy[k] === 'string' && (copy[k].startsWith('{') || copy[k].startsWith('['))) {
          try {
            copy[k] = JSON.parse(copy[k]);
          } catch {}
        }
      }
      return safeTable === 'staff_users' ? sanitizeStaffRecordForRead(copy) : copy;
    });

    res.json({ success: true, data: parsed });
  } catch (err: any) {
    if (conn) {
      try { await conn.end(); } catch {}
    }
    if (err.code === 'ER_NO_SUCH_TABLE') {
      return res.json({ success: true, data: [] });
    }
    const isConnRefused = ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'PROTOCOL_CONNECTION_LOST'].includes(err.code);
    if (isConnRefused) {
      return res.json({ success: false, data: [], isUnreachable: true, error: formatMySqlError(err, config), code: err.code });
    }
    res.status(400).json({ success: false, error: formatMySqlError(err, config), code: err.code });
  }
});

// 4b. Super Admin operational wipe endpoint (preserves store_settings, locations, and active super admin)
app.post('/api/db/mysql/wipe-operational', apiRateLimiter, async (req, res) => {
  const reqAuth = extractRequestAuth(req);
  const { preserveStaffId, config: userConfig } = req.body || {};
  const config = getMysqlConfig(userConfig);

  const firewallViolation = isPrivateOrRestrictedHost(config.host, config.port);
  if (firewallViolation) {
    return res.status(400).json({ success: false, error: firewallViolation, isRestrictedHost: true });
  }

  let conn: mysql.Connection | null = null;
  try {
    conn = await mysql.createConnection({
      ...config,
      connectTimeout: 6000,
    });

    const resolvedAuth = await resolveMySqlAuthContext(conn, reqAuth);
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

    await conn.end();
    conn = null;
    res.json({
      success: true,
      deletedCount: deletedTables,
      message: `Operational MySQL tables cleared (${deletedTables} collections wiped; store_settings & locations preserved).`,
    });
  } catch (err: any) {
    if (conn) {
      try { await conn.end(); } catch {}
    }
    res.status(400).json({ success: false, error: formatMySqlError(err, config), code: err.code });
  }
});

// 5. Insecure legacy GET endpoint: Strictly forbidden to prevent credential exposure in URL query strings
app.get('/api/db/mysql/:table', (_req, res) => {
  res.status(403).json({
    error: 'Forbidden: Passing database queries or credentials via GET query parameters is prohibited by security policy. Use POST /api/db/mysql/fetch-table instead.',
  });
});

// Mount Vite or serve static files
async function startServer() {
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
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

startServer();
