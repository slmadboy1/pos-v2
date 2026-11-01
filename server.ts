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

// 1. Test live MySQL connection
app.post('/api/db/mysql/test', async (req, res) => {
  const config = getMysqlConfig(req.body);
  try {
    const conn = await mysql.createConnection({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      ssl: config.ssl,
      connectTimeout: 4000,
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
    let friendlyError = err.message || 'Unknown connection error';
    if (err.code === 'ECONNREFUSED') {
      friendlyError = `Connection refused at ${config.host}:${config.port}. Ensure your MySQL server (mysqld/MariaDB/XAMPP/WAMP) is running and accessible on this port.`;
    } else if (err.code === 'ER_ACCESS_DENIED_ERROR') {
      friendlyError = `Access denied for user "${config.user}". Please verify username and password.`;
    }
    res.status(400).json({
      success: false,
      error: friendlyError,
      code: err.code,
    });
  }
});

// 2. Direct migration: create tables & sync all records directly into MySQL
app.post('/api/db/mysql/migrate-now', async (req, res) => {
  const { sql, config: userConfig } = req.body;
  const config = getMysqlConfig(userConfig);

  if (!sql || typeof sql !== 'string') {
    return res.status(400).json({ success: false, error: 'No SQL script provided for migration' });
  }

  try {
    // Connect without database first in case database needs to be created
    const conn = await mysql.createConnection({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      ssl: config.ssl,
      multipleStatements: true,
    });

    // Ensure database exists
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${config.database}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conn.query(`USE \`${config.database}\``);

    // Execute the migration SQL script
    await conn.query(sql);

    // Verify created tables
    const [tables]: any = await conn.query('SHOW TABLES');
    await conn.end();

    const tableNames = tables.map((t: any) => Object.values(t)[0]);

    res.json({
      success: true,
      message: `Direct migration complete! Database "${config.database}" now contains ${tableNames.length} tables.`,
      tables: tableNames,
    });
  } catch (err: any) {
    console.error('[MySQL Server] Migration error:', err);
    res.status(500).json({
      success: false,
      error: err.message || 'MySQL migration execution failed',
      code: err.code,
    });
  }
});

// 3. Live mutation endpoint: executes INSERT/UPDATE/DELETE directly on MySQL
app.post('/api/db/mysql/mutate', async (req, res) => {
  const { table, operation, data, config: userConfig } = req.body;
  const config = getMysqlConfig(userConfig);

  if (!table || !data) {
    return res.status(400).json({ success: false, error: 'Table name and data required' });
  }

  try {
    const conn = await mysql.createConnection(config);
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
    res.json({ success: true, message: `Successfully synced mutation to MySQL table "${table}"` });
  } catch (err: any) {
    console.error(`[MySQL Server] Mutation error on ${table}:`, err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 4. Fetch table records from MySQL
app.get('/api/db/mysql/:table', async (req, res) => {
  const table = req.params.table;
  const config = getMysqlConfig(req.query);

  try {
    const conn = await mysql.createConnection(config);
    const [rows]: any = await conn.query(`SELECT * FROM \`${table}\` LIMIT 1000`);
    await conn.end();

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

    res.json(parsed);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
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
