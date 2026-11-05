import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import mysql from 'mysql2/promise';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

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
const RATE_LIMIT_MAX = 45; // Max 45 DB operations per minute per IP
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

// Safe SQL Identifier Validator (Prevents SQL injection on table and column names)
const SQL_IDENTIFIER_REGEX = /^[a-zA-Z0-9_]{1,64}$/;

function isValidSqlIdentifier(name: string): boolean {
  return typeof name === 'string' && SQL_IDENTIFIER_REGEX.test(name);
}

// Helper to create MySQL connection from request config or default
function getMysqlConfig(bodyConfig: any) {
  const host = bodyConfig?.host || process.env.MYSQL_HOST || 'textile-pos-db';
  const port = Number(bodyConfig?.port || process.env.MYSQL_PORT || 3306);
  return {
    host,
    port,
    user: bodyConfig?.username || process.env.MYSQL_USER || 'root',
    password: bodyConfig?.password || process.env.MYSQL_PASSWORD || '',
    database: bodyConfig?.databaseName || process.env.MYSQL_DATABASE || 'textile_pos_erp',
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
// Database Endpoints with Strict Security Checks
// -------------------------------------------------------------

// 1. Test live MySQL connection
app.post('/api/db/mysql/test', apiRateLimiter, async (req, res) => {
  const config = getMysqlConfig(req.body);

  const firewallViolation = isPrivateOrRestrictedHost(config.host, config.port);
  if (firewallViolation) {
    return res.status(400).json({
      success: false,
      error: firewallViolation,
      isRestrictedHost: true,
    });
  }

  try {
    const conn = await mysql.createConnection({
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
    await conn.end();

    res.json({
      success: true,
      message: `Successfully connected to MySQL server (Version: ${version}) at ${config.host}:${config.port}. Database "${config.database}" ${dbExists ? 'is ready' : 'will be created on migration'}.`,
      version,
      database: config.database,
      dbExists,
    });
  } catch (err: any) {
    res.status(400).json({
      success: false,
      error: formatMySqlError(err, config),
      code: err.code,
    });
  }
});

// 2. Direct migration: create tables & sync records with strict script inspection
app.post('/api/db/mysql/migrate-now', apiRateLimiter, async (req, res) => {
  const { sql, config: userConfig } = req.body;
  const config = getMysqlConfig(userConfig);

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

  // Security Inspection: Block dangerous OS command execution or file exfiltration keywords
  const dangerousKeywords = [
    'INTO OUTFILE',
    'INTO DUMPFILE',
    'LOAD DATA LOCAL INFILE',
    'LOAD_FILE',
    'SHUTDOWN',
    'GRANT ALL',
    'REVOKE ALL',
  ];
  const upperSql = sql.toUpperCase();
  for (const kw of dangerousKeywords) {
    if (upperSql.includes(kw)) {
      return res.status(403).json({
        success: false,
        error: `Security Alert: SQL contains restricted statement "${kw}". Operation denied.`,
      });
    }
  }

  let conn: any = null;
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

// 3. Live mutation endpoint: executes sanitized INSERT/UPDATE/DELETE
app.post('/api/db/mysql/mutate', apiRateLimiter, async (req, res) => {
  const { table, operation, data, config: userConfig } = req.body;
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

  let conn: any = null;
  try {
    conn = await mysql.createConnection({
      ...config,
      connectTimeout: 5000,
    });

    if (operation === 'DELETE' && data.id) {
      await conn.query(`DELETE FROM \`${table}\` WHERE id = ?`, [data.id]);
    } else {
      const values = keys.map((k) => {
        const v = data[k];
        return typeof v === 'object' && v !== null ? JSON.stringify(v) : v;
      });
      const placeholders = keys.map(() => '?').join(', ');
      const query = `REPLACE INTO \`${table}\` (\`${keys.join('`, `')}\`) VALUES (${placeholders})`;
      await conn.query(query, values);
    }

    await conn.end();
    conn = null;
    res.json({ success: true, message: `Successfully synced mutation to MySQL table "${table}"` });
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

// 4. Fetch table records from MySQL via POST with strict identifier check
app.post('/api/db/mysql/fetch-table', apiRateLimiter, async (req, res) => {
  const { table, config: userConfig } = req.body;
  const config = getMysqlConfig(userConfig);

  const firewallViolation = isPrivateOrRestrictedHost(config.host, config.port);
  if (firewallViolation) {
    return res.json({ success: false, data: [], error: firewallViolation, isRestrictedHost: true });
  }

  if (!table || !isValidSqlIdentifier(table)) {
    return res.status(400).json({ success: false, error: 'Invalid or disallowed table identifier' });
  }

  let conn: any = null;
  try {
    conn = await mysql.createConnection({
      ...config,
      connectTimeout: 5000,
    });
    const [rows]: any = await conn.query(`SELECT * FROM \`${table}\` LIMIT 1000`);
    await conn.end();
    conn = null;

    // Parse JSON columns if any
    const parsed = rows.map((row: any) => {
      const copy = { ...row };
      for (const k of Object.keys(copy)) {
        if (typeof copy[k] === 'string' && (copy[k].startsWith('{') || copy[k].startsWith('['))) {
          try {
            copy[k] = JSON.parse(copy[k]);
          } catch {}
        }
      }
      return copy;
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
