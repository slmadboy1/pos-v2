import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import {
  getDefaultAuthorityFilePath,
  resolveSystemDatabaseState,
  writePersistedBackendAuthority,
} from './backendAuthorityStore';
import {
  extractErpSessionFromRequest,
  verifyServerBootstrapSecret,
} from './erpAuth';
import {
  getFirebaseProjectConfig,
  readFirebaseAppletConfig,
  resetFirebaseAdminCache,
  validateFirebaseConfigPayload,
} from './firebaseAdmin';
import {
  buildServerOwnedMysqlConfig,
  openPinnedMySqlConnection,
  ServerOwnedMysqlConfig,
} from './mysqlSecurityTransport';
import {
  resolveCredentialStoreKey,
  writeEncryptedMysqlCredentials,
} from './mysqlCredentialStore';
import {
  isMysqlServerEnvConfigured,
  isProductionNodeEnv,
  isSelfHostedDbConfigEnabled,
  resolveAuthoritativeBackendConstraint,
  sanitizeServerErrorMessage,
} from './runtimeConfig';
import { isValidSqlIdentifier } from '../utils/mysqlSecurityPolicy';

function formatProvisioningMysqlError(err: any, cfg: ServerOwnedMysqlConfig, env?: Record<string, string | undefined>): string {
  const isProd = isProductionNodeEnv(env);
  if (err?.code === 'SSRF_BLOCKED' || err?.code === 'SSRF_DNS_PRIVATE_IP' || err?.code === 'SSRF_PORT_BLOCKED') {
    return err.message;
  }
  if (err?.code === 'ER_ACCESS_DENIED_ERROR') {
    return isProd
      ? 'MySQL authentication failed. Verify credentials.'
      : `Access denied for MySQL user "${cfg.user}". Verify credentials.`;
  }
  if (err?.code === 'ECONNREFUSED') {
    return isProd
      ? 'MySQL connection was refused.'
      : `Connection refused at ${cfg.host}:${cfg.port}. Ensure MySQL is running and accessible.`;
  }
  if (err?.code === 'ETIMEDOUT') {
    return isProd ? 'MySQL connection timed out.' : `Connection timed out to ${cfg.host}:${cfg.port}.`;
  }
  return sanitizeServerErrorMessage(err, 'MySQL validation connection failed.', env);
}

export interface SystemProvisioningRouteDeps {
  app: express.Express;
  apiRateLimiter: express.RequestHandler;
  signingSecret: string;
  authorityFilePath?: string;
  firebaseConfigPath?: string;
  credentialStorePath?: string;
  credentialKeyFilePath?: string;
  env?: Record<string, string | undefined>;
  createConnection?: (
    cfg: ServerOwnedMysqlConfig,
    opts?: { includeDatabase?: boolean; env?: Record<string, string | undefined> }
  ) => Promise<mysql.Connection>;
  onFirebaseConfigured?: () => void;
}

function extractBootstrapSecretFromReq(req: express.Request): string {
  const hdr = req.headers['x-erp-bootstrap-secret'];
  const headerVal = Array.isArray(hdr) ? hdr[0] : hdr;
  const bodyVal = req.body?.bootstrapSecret;
  return String(headerVal || bodyVal || '').trim();
}

export function buildNonSensitiveCapabilities(params: {
  env?: Record<string, string | undefined>;
  firebaseConfigPath?: string;
  authorityFilePath?: string;
  credentialStorePath?: string;
  credentialKeyFilePath?: string;
}) {
  const env = params.env || process.env;
  const proj = getFirebaseProjectConfig(params.firebaseConfigPath, env);
  const state = resolveSystemDatabaseState({
    env,
    firebaseConfigured: proj.configured,
    authorityFilePath: params.authorityFilePath || getDefaultAuthorityFilePath(),
    credentialStorePath: params.credentialStorePath,
    credentialKeyFilePath: params.credentialKeyFilePath,
  });
  const selfHosted = isSelfHostedDbConfigEnabled(env);
  const selfHostedEncryptionConfigured = selfHosted
    ? resolveCredentialStoreKey({
        env,
        credentialStorePath: params.credentialStorePath,
        credentialKeyFilePath: params.credentialKeyFilePath,
      }).ok
    : false;

  return {
    environment: isProductionNodeEnv(env) ? 'production' : 'development',
    selfHostedDbConfigEnabled: selfHosted,
    selfHostedEncryptionConfigured,
    authoritativeBackendLock: state.authoritativeBackendLock,
    persistedAuthoritativeBackend: state.persistedAuthoritativeBackend,
    effectiveAuthoritativeBackend: state.effectiveAuthoritativeBackend,
    mysqlServerConfigured: state.mysqlServerConfigured,
    firebaseConfigured: state.firebaseConfigured,
    bootstrapEnabled: String(env.ERP_BOOTSTRAP_ENABLED || '').trim().toLowerCase() === 'true',
    setupRequired: state.setupRequired,
    conflict: state.conflict,
    ...(state.configErrorCode ? { configErrorCode: state.configErrorCode } : {}),
    ...(state.configError ? { configError: state.configError } : {}),
  };
}

export function registerSystemProvisioningRoutes(deps: SystemProvisioningRouteDeps): void {
  const { app, apiRateLimiter, signingSecret } = deps;
  const authorityFilePath = deps.authorityFilePath || getDefaultAuthorityFilePath();
  const firebaseConfigPath =
    deps.firebaseConfigPath || path.join(process.cwd(), 'firebase-applet-config.json');
  const { credentialStorePath, credentialKeyFilePath } = deps;
  const getEnv = () => deps.env || process.env;

  app.get('/api/system/capabilities', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.json(
      buildNonSensitiveCapabilities({
        env: getEnv(),
        firebaseConfigPath,
        authorityFilePath,
        credentialStorePath,
        credentialKeyFilePath,
      })
    );
  });

  app.get('/api/system/firebase-web-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const env = getEnv();
    const proj = getFirebaseProjectConfig(firebaseConfigPath, env);
    if (!proj.configured) {
      return res.json({ configured: false, config: null });
    }
    const raw = readFirebaseAppletConfig(firebaseConfigPath, env);
    const validated = validateFirebaseConfigPayload(raw);
    if (!validated.valid || !validated.config) {
      return res.json({ configured: false, config: null });
    }
    return res.json({
      configured: true,
      config: validated.config,
    });
  });

  app.post('/api/system/configure-firebase', apiRateLimiter, async (req, res) => {
    try {
      const env = getEnv();
      const envLock = resolveAuthoritativeBackendConstraint(env);
      if (envLock.error) {
        return res.status(503).json({
          success: false,
          code: 'PRODUCTION_CONFIG_ERROR',
          error: envLock.error,
        });
      }
      if (envLock.backend === 'mysql') {
        return res.status(409).json({
          success: false,
          code: 'AUTHORITATIVE_BACKEND_MISMATCH',
          error: 'Server is locked to MySQL authoritative backend; cannot configure Firebase.',
        });
      }

      const currentProj = getFirebaseProjectConfig(firebaseConfigPath, env);
      const currentState = resolveSystemDatabaseState({
        env,
        firebaseConfigured: currentProj.configured,
        authorityFilePath,
        credentialStorePath,
        credentialKeyFilePath,
      });

      const alreadyConfigured =
        currentState.firebaseConfigured ||
        currentState.mysqlServerConfigured ||
        Boolean(currentState.persistedAuthoritativeBackend);

      const reqSession = extractErpSessionFromRequest(req, signingSecret);
      const providedBootstrap = extractBootstrapSecretFromReq(req);
      const bootstrapValid = Boolean(
        providedBootstrap &&
          verifyServerBootstrapSecret({ providedSecret: providedBootstrap, env }).valid
      );

      const isProd = isProductionNodeEnv(env);
      const bootstrapRequiredForInitialSetup =
        String(env.ERP_BOOTSTRAP_ENABLED || '').trim().toLowerCase() === 'true';
      // SECURITY: `forceReplace` is NEVER an authorization bypass.
      const isAuthorizedAdminOrBootstrap = reqSession?.role === 'super_admin' || bootstrapValid;
      if (isProd && alreadyConfigured && !isAuthorizedAdminOrBootstrap) {
        return res.status(403).json({
          success: false,
          code: 'SETUP_ALREADY_CONFIGURED',
          error:
            'Database configuration is already initialized. Super Admin authentication or valid bootstrap secret is required to modify Firebase configuration in production.',
        });
      }
      if (isProd && !alreadyConfigured && bootstrapRequiredForInitialSetup && !isAuthorizedAdminOrBootstrap) {
        return res.status(403).json({
          success: false,
          code: 'BOOTSTRAP_SECRET_REQUIRED',
          error: 'Valid server bootstrap secret or Super Admin session is required for initial production setup.',
        });
      }

      const validation = validateFirebaseConfigPayload(req.body?.config);
      if (!validation.valid || !validation.config) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_FIREBASE_CONFIG',
          error: validation.error || 'Invalid Firebase configuration JSON.',
        });
      }

      const dir = path.dirname(firebaseConfigPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      }
      const tmpPath = `${firebaseConfigPath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
      try {
        fs.writeFileSync(tmpPath, JSON.stringify(validation.config, null, 2), { encoding: 'utf8', mode: 0o600 });
        fs.renameSync(tmpPath, firebaseConfigPath);
        try {
          fs.chmodSync(firebaseConfigPath, 0o600);
        } catch {}
      } catch (writeErr) {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {}
        throw writeErr;
      }

      resetFirebaseAdminCache();
      deps.onFirebaseConfigured?.();

      return res.json({
        success: true,
        message: 'Firebase configuration validated and saved on server.',
        capabilities: buildNonSensitiveCapabilities({
          env,
          firebaseConfigPath,
          authorityFilePath,
          credentialStorePath,
          credentialKeyFilePath,
        }),
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: sanitizeServerErrorMessage(err, 'Failed to save Firebase configuration.', getEnv()),
      });
    }
  });

  app.post('/api/system/activate-backend', apiRateLimiter, async (req, res) => {
    try {
      const env = getEnv();
      const rawProvider = String(req.body?.provider || '')
        .trim()
        .toLowerCase();
      if (rawProvider !== 'mysql' && rawProvider !== 'firestore') {
        return res.status(400).json({
          success: false,
          code: 'UNSUPPORTED_AUTHORITATIVE_PROVIDER',
          error: 'Authoritative backend provider must be either "mysql" or "firestore".',
        });
      }
      const targetProvider: 'mysql' | 'firestore' = rawProvider;

      const envLock = resolveAuthoritativeBackendConstraint(env);
      if (envLock.error) {
        return res.status(503).json({
          success: false,
          code: 'PRODUCTION_CONFIG_ERROR',
          error: envLock.error,
        });
      }
      if (envLock.backend && envLock.backend !== targetProvider) {
        return res.status(409).json({
          success: false,
          code: 'AUTHORITATIVE_BACKEND_MISMATCH',
          error: `Server authoritative backend is locked to "${envLock.backend}". Cannot activate "${targetProvider}".`,
        });
      }

      const proj = getFirebaseProjectConfig(firebaseConfigPath, env);
      const currentState = resolveSystemDatabaseState({
        env,
        firebaseConfigured: proj.configured,
        authorityFilePath,
        credentialStorePath,
        credentialKeyFilePath,
      });

      const reqSession = extractErpSessionFromRequest(req, signingSecret);
      const providedBootstrap = extractBootstrapSecretFromReq(req);
      const bootstrapValid = Boolean(
        providedBootstrap &&
          verifyServerBootstrapSecret({ providedSecret: providedBootstrap, env }).valid
      );

      const isProdActivate = isProductionNodeEnv(env);
      const bootstrapEnabledActivate =
        String(env.ERP_BOOTSTRAP_ENABLED || '').trim().toLowerCase() === 'true';
      const isAuthorizedActivate = reqSession?.role === 'super_admin' || bootstrapValid;

      if (
        isProdActivate &&
        !currentState.persistedAuthoritativeBackend &&
        bootstrapEnabledActivate &&
        !isAuthorizedActivate
      ) {
        return res.status(403).json({
          success: false,
          code: 'BOOTSTRAP_SECRET_REQUIRED',
          error: 'Valid server bootstrap secret or Super Admin session is required to activate the initial production backend.',
        });
      }

      // Once a backend is persisted on the server, switching to the other backend requires
      // explicit Super Admin authorization + confirmCutover=true.
      if (
        currentState.persistedAuthoritativeBackend &&
        currentState.persistedAuthoritativeBackend !== targetProvider
      ) {
        if (reqSession?.role !== 'super_admin') {
          return res.status(403).json({
            success: false,
            code: 'AUTHORITATIVE_BACKEND_ALREADY_ACTIVE',
            error: `Authoritative backend is already locked to "${currentState.persistedAuthoritativeBackend}". Switching engines requires Super Admin authorization and controlled cutover.`,
          });
        }
        if (!req.body?.confirmCutover) {
          return res.status(409).json({
            success: false,
            code: 'AUTHORITATIVE_BACKEND_ALREADY_ACTIVE',
            error: `Authoritative backend is currently "${currentState.persistedAuthoritativeBackend}". Pass confirmCutover: true after migration verification to switch.`,
          });
        }
      }

      if (targetProvider === 'firestore') {
        if (!proj.configured) {
          return res.status(400).json({
            success: false,
            code: 'FIREBASE_NOT_CONFIGURED',
            error:
              proj.reason ||
              'Firebase project configuration is not valid. Upload or configure valid Firebase credentials first.',
          });
        }

        writePersistedBackendAuthority(
          {
            authoritativeBackend: 'firestore',
            updatedBy: reqSession?.staffId || 'setup_wizard',
            source: 'setup_wizard',
          },
          authorityFilePath
        );

        return res.json({
          success: true,
          authoritativeBackend: 'firestore',
          message: 'Cloud Firestore validated and persisted as the sole authoritative backend.',
          capabilities: buildNonSensitiveCapabilities({
            env,
            firebaseConfigPath,
            authorityFilePath,
            credentialStorePath,
            credentialKeyFilePath,
          }),
        });
      }

      // Target: MySQL
      const userConfig = req.body?.config;
      const cfgCheck = buildServerOwnedMysqlConfig({
        bodyConfig: userConfig,
        authRole: reqSession?.role,
        isBootstrap: bootstrapValid,
        env,
        credentialStorePath,
        credentialKeyFilePath,
      });

      if (!cfgCheck.allowed || !cfgCheck.config) {
        return res.status(cfgCheck.statusCode || 403).json({
          success: false,
          code: cfgCheck.code || 'CLIENT_MYSQL_CONFIG_FORBIDDEN',
          error: cfgCheck.error || 'MySQL configuration rejected by security policy.',
        });
      }

      const cfg = cfgCheck.config;
      if (cfg.source === 'dev_default' && !isMysqlServerEnvConfigured(env)) {
        return res.status(503).json({
          success: false,
          code: 'MYSQL_SERVER_NOT_CONFIGURED',
          error:
            'No server-side MySQL configuration (MYSQL_HOST, MYSQL_USER, MYSQL_PASSWORD) is configured and self-hosted browser config is disabled.',
        });
      }

      if (!isValidSqlIdentifier(cfg.database)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_DATABASE_IDENTIFIER',
          error: 'Invalid MySQL database name identifier.',
        });
      }

      const requiresEncryptedStore =
        cfg.source === 'self_hosted_super_admin' && !isMysqlServerEnvConfigured(env);
      if (requiresEncryptedStore) {
        const keyCheck = resolveCredentialStoreKey({
          env,
          credentialStorePath,
          credentialKeyFilePath,
        });
        if (!keyCheck.ok) {
          return res.status(503).json({
            success: false,
            code: keyCheck.code || 'CREDENTIAL_ENCRYPTION_KEY_MISSING',
            error:
              keyCheck.error ||
              'Self-hosted MySQL activation requires ERP_CREDENTIAL_ENCRYPTION_KEY (or ERP_CREDENTIAL_KEY_FILE) configured separately on the server.',
          });
        }
      }

      let conn: mysql.Connection | null = null;
      let dbExists = false;
      try {
        const connector = deps.createConnection || openPinnedMySqlConnection;
        conn = await connector(cfg, { includeDatabase: false, env });
        await conn.query('SELECT 1');
        try {
          await conn.query(`USE \`${cfg.database}\``);
          dbExists = true;
        } catch {
          dbExists = false;
        }
        await conn.end();
        conn = null;
      } catch (err: any) {
        if (conn) {
          try {
            await conn.end();
          } catch {}
        }
        const isSsrf =
          err?.code === 'SSRF_BLOCKED' ||
          err?.code === 'SSRF_DNS_PRIVATE_IP' ||
          err?.code === 'SSRF_PORT_BLOCKED';
        return res.status(isSsrf ? 400 : 503).json({
          success: false,
          code: err?.code || 'MYSQL_VALIDATION_FAILED',
          error: formatProvisioningMysqlError(err, cfg, env),
        });
      }

      if (requiresEncryptedStore) {
        const storeRes = writeEncryptedMysqlCredentials(
          {
            host: cfg.host,
            port: cfg.port,
            user: cfg.user,
            password: cfg.password,
            database: cfg.database,
            sslRequested: Boolean(cfg.ssl),
            updatedBy: reqSession?.staffId || (bootstrapValid ? 'bootstrap_admin' : 'setup_wizard'),
          },
          { env, credentialStorePath, credentialKeyFilePath }
        );
        if (!storeRes.ok) {
          return res.status(503).json({
            success: false,
            code: storeRes.code || 'CREDENTIAL_ENCRYPTION_KEY_MISSING',
            error:
              storeRes.error ||
              'Failed to persist encrypted self-hosted MySQL credentials on the server.',
          });
        }
      }

      writePersistedBackendAuthority(
        {
          authoritativeBackend: 'mysql',
          updatedBy: reqSession?.staffId || (bootstrapValid ? 'bootstrap_admin' : 'setup_wizard'),
          source: 'setup_wizard',
        },
        authorityFilePath
      );

      // Return ONLY non-sensitive activation status (NEVER return password, host, username, or URI)
      return res.json({
        success: true,
        authoritativeBackend: 'mysql',
        dbExists,
        message: 'MySQL connection validated and persisted as the sole authoritative backend.',
        capabilities: buildNonSensitiveCapabilities({
          env,
          firebaseConfigPath,
          authorityFilePath,
          credentialStorePath,
          credentialKeyFilePath,
        }),
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: sanitizeServerErrorMessage(err, 'Failed to activate authoritative backend.', getEnv()),
      });
    }
  });
}
