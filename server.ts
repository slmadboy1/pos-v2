import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import mysql from 'mysql2/promise';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

app.use(express.json({ limit: '50mb' }));

// Helper to create MySQL connection from request config or default
function getMysqlConfig(bodyConfig: any) {
  return {
    host: bodyConfig?.host || process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(bodyConfig?.port || process.env.MYSQL_PORT || 3306),
    user: bodyConfig?.username || process.env.MYSQL_USER || 'root',
    password: bodyConfig?.password || process.env.MYSQL_PASSWORD || '',
    database: bodyConfig?.databaseName || process.env.MYSQL_DATABASE || 'textile_pos_erp',
    ssl: bodyConfig?.sslMode ? { rejectUnauthorized: false } : undefined,
    connectTimeout: 5000,
  };
}

function checkRestrictedHost(host: string): string | null {
  const h = (host || '').toLowerCase().trim();
  if (h.includes('infinityfree.com') || h.includes('epizy.com') || h.includes('byetcluster') || h.includes('rf.gd') || h.includes('000webhost')) {
    return 'InfinityFree Free Hosting strictly blocks external remote connections to port 3306 (they only allow internal PHP scripts running on their own servers). Remote web apps cannot open TCP connections to sql*.infinityfree.com.\n\nTo import your data into your InfinityFree MySQL database:\n1. Click "Download MySQL .SQL Dump" (or "Copy SQL") in the Migration tab.\n2. Open phpMyAdmin in your InfinityFree VistaPanel.\n3. Click your database name in the left sidebar.\n4. Click "Import" at the top and upload the .sql file (or open the "SQL" tab and paste the script).';
  }
  return null;
}

function formatMySqlError(err: any, config: any): string {
  if (err.code === 'EAI_AGAIN' || err.code === 'ENOTFOUND') {
    return `Cannot resolve host "${config.host}". The hostname does not exist on the public internet or DNS lookup timed out. (Note: InfinityFree hosts like sql*.infinityfree.com are private to InfinityFree servers and cannot be reached remotely).`;
  }
  if (err.code === 'ETIMEDOUT') {
    return `Connection to ${config.host}:${config.port} timed out after 5 seconds. The host may be behind a firewall blocking port 3306, or external remote MySQL access is disabled.`;
  }
  if (err.code === 'ECONNREFUSED') {
    if (config.host === '127.0.0.1' || config.host === 'localhost') {
      return `Connection refused at ${config.host}:${config.port}. Note: This app is running in a cloud container environment where no local MySQL server is running on 127.0.0.1. To connect to XAMPP/WAMP on your computer, forward port 3306 using ngrok (e.g. "ngrok tcp 3306") and set the host to your ngrok domain (e.g. 0.tcp.ngrok.io) and port, or use a cloud-hosted MySQL database.`;
    }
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

// 1. Test live MySQL connection
app.post('/api/db/mysql/test', async (req, res) => {
  const config = getMysqlConfig(req.body);

  const restrictedNotice = checkRestrictedHost(config.host);
  if (restrictedNotice) {
    return res.status(400).json({
      success: false,
      error: restrictedNotice,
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

    // Check if database exists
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

// 2. Direct migration: create tables & sync all records directly into MySQL
app.post('/api/db/mysql/migrate-now', async (req, res) => {
  const { sql, config: userConfig } = req.body;
  const config = getMysqlConfig(userConfig);

  const restrictedNotice = checkRestrictedHost(config.host);
  if (restrictedNotice) {
    return res.status(400).json({
      success: false,
      error: restrictedNotice,
      isRestrictedHost: true,
    });
  }

  if (!sql || typeof sql !== 'string') {
    return res.status(400).json({ success: false, error: 'No SQL script provided for migration' });
  }

  let conn: any = null;
  try {
    // Attempt connecting directly to the database first (supports shared hosting with pre-created DBs)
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
        // If database does not exist, connect without database to create it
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
    if (isConnRefused) {
      console.warn(`[MySQL Server] Notice: Could not connect to MySQL host ${config.host}:${config.port} (${err.code}). Remote MySQL server is currently offline or unreachable.`);
    } else {
      console.warn(`[MySQL Server] Migration notice:`, err.message || err);
    }
    res.status(400).json({
      success: false,
      isUnreachable: isConnRefused,
      error: formatMySqlError(err, config),
      code: err.code,
    });
  }
});

// 3. Live mutation endpoint: executes INSERT/UPDATE/DELETE directly on MySQL
app.post('/api/db/mysql/mutate', async (req, res) => {
  const { table, operation, data, config: userConfig } = req.body;
  const config = getMysqlConfig(userConfig);

  const restrictedNotice = checkRestrictedHost(config.host);
  if (restrictedNotice) {
    return res.status(400).json({ success: false, error: restrictedNotice });
  }

  if (!table || !data) {
    return res.status(400).json({ success: false, error: 'Table name and data required' });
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
      // REPLACE INTO for idempotent upsert
      const keys = Object.keys(data);
      const values = Object.values(data).map((v) =>
        typeof v === 'object' && v !== null ? JSON.stringify(v) : v
      );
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
      console.warn(`[MySQL Server] Notice: Could not sync mutation to "${table}" because MySQL host ${config.host}:${config.port} is unreachable (${err.code}). Mutation buffered locally.`);
      return res.json({ success: false, bufferedLocally: true, isUnreachable: true, error: formatMySqlError(err, config), code: err.code });
    }
    console.warn(`[MySQL Server] Mutation warning on ${table}:`, err.message);
    res.status(400).json({ success: false, error: formatMySqlError(err, config), code: err.code });
  }
});

// 4. Fetch table records from MySQL via POST (securely accepts credentials in body)
app.post('/api/db/mysql/fetch-table', async (req, res) => {
  const { table, config: userConfig } = req.body;
  const config = getMysqlConfig(userConfig);

  const restrictedNotice = checkRestrictedHost(config.host);
  if (restrictedNotice) {
    return res.json({ success: false, data: [], error: restrictedNotice, isRestrictedHost: true });
  }

  if (!table) {
    return res.status(400).json({ success: false, error: 'Table name is required' });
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
    // If the table does not exist yet in MySQL, gracefully return empty data instead of crashing
    if (err.code === 'ER_NO_SUCH_TABLE') {
      return res.json({ success: true, data: [] });
    }
    const isConnRefused = ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'PROTOCOL_CONNECTION_LOST'].includes(err.code);
    if (isConnRefused) {
      console.warn(`[MySQL Server] Notice: MySQL host ${config.host}:${config.port} is currently offline/unreachable (${err.code}). Table "${table}" returning fallback.`);
      return res.json({ success: false, data: [], isUnreachable: true, error: formatMySqlError(err, config), code: err.code });
    }
    console.warn(`[MySQL Server] Fetch table warning on ${table}:`, err.message);
    res.status(400).json({ success: false, error: formatMySqlError(err, config), code: err.code });
  }
});

// Legacy GET endpoint for backward compatibility
app.get('/api/db/mysql/:table', async (req, res) => {
  const table = req.params.table;
  const config = getMysqlConfig(req.query);

  let conn: any = null;
  try {
    conn = await mysql.createConnection(config);
    const [rows]: any = await conn.query(`SELECT * FROM \`${table}\` LIMIT 1000`);
    await conn.end();
    conn = null;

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

    res.json(parsed);
  } catch (err: any) {
    if (conn) {
      try { await conn.end(); } catch {}
    }
    console.warn(`[MySQL Server] Legacy GET /api/db/mysql/${table} notice:`, err.message);
    res.json([]);
  }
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
    console.log(`[Textile POS Server] Full-Stack server running on port ${PORT}`);
  });
}

startServer();
