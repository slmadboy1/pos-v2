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
  getAdminFirestore,
  getFirebaseProjectConfig,
  isFirestoreAdminPermissionError,
  readFirebaseAppletConfig,
  resetFirebaseAdminCache,
  validateFirebaseConfigPayload,
  verifyFirebaseCandidateConnectivity,
  withFirestoreTimeout,
} from './firebaseAdmin';
import {
  FirestoreAdminLike,
  inspectFirestoreInstallationState,
} from './firestoreAuth';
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
  getFirestoreDb?: () => FirestoreAdminLike;
  verifyFirestoreConnection?: () => Promise<{ ok: boolean; code?: string; error?: string }>;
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
  const encryptionKeyConfigured = resolveCredentialStoreKey({
    env,
    credentialStorePath: params.credentialStorePath,
    credentialKeyFilePath: params.credentialKeyFilePath,
  }).ok;
  const selfHostedEncryptionConfigured = selfHosted ? encryptionKeyConfigured : false;

  return {
    environment: isProductionNodeEnv(env) ? 'production' : 'development',
    selfHostedDbConfigEnabled: selfHosted,
    selfHostedEncryptionConfigured,
    encryptionKeyConfigured,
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

  app.get(['/setup', '/first-run', '/bootstrap'], async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
      const env = getEnv();
      const proj = getFirebaseProjectConfig(firebaseConfigPath, env);
      const state = resolveSystemDatabaseState({
        env,
        firebaseConfigured: proj.configured,
        authorityFilePath,
        credentialStorePath,
        credentialKeyFilePath,
      });
      if (state.setupRequired || state.conflict || state.configError || !state.effectiveAuthoritativeBackend) {
        return next();
      }
      let isInitialized = false;
      if (state.effectiveAuthoritativeBackend === 'firestore') {
        const fsDb = deps.getFirestoreDb
          ? deps.getFirestoreDb()
          : (getAdminFirestore() as unknown as FirestoreAdminLike);
        const installState = await withFirestoreTimeout(
          inspectFirestoreInstallationState(fsDb),
          8000,
          'Timed out verifying installation state.'
        );
        isInitialized = installState.status === 'initialized';
      } else {
        const cfgCheck = buildServerOwnedMysqlConfig({
          bodyConfig: { activeProvider: 'mysql' },
          env,
          credentialStorePath,
          credentialKeyFilePath,
          allowEncryptedStoreRead:
            state.persistedAuthoritativeBackend === 'mysql' ||
            state.authoritativeBackendLock === 'mysql',
        });
        if (cfgCheck.allowed && cfgCheck.config) {
          const connector = deps.createConnection || openPinnedMySqlConnection;
          let conn: mysql.Connection | null = null;
          try {
            conn = await connector(cfgCheck.config, { includeDatabase: true, env });
            const [staffRows]: any = await conn.query('SELECT COUNT(*) AS cnt FROM `staff_users`');
            const [credRows]: any = await conn.query('SELECT COUNT(*) AS cnt FROM `staff_credentials_private`');
            isInitialized = Number(staffRows?.[0]?.cnt || 0) > 0 && Number(credRows?.[0]?.cnt || 0) > 0;
          } catch {
            isInitialized = false;
          } finally {
            if (conn) try { await conn.end(); } catch {}
          }
        }
      }
      if (!isInitialized) {
        return next();
      }
      const accept = String(req.headers.accept || '').toLowerCase();
      if (accept.includes('application/json') && !accept.includes('text/html')) {
        return res.status(403).json({
          success: false,
          code: 'SETUP_ALREADY_COMPLETED',
          setupCompleted: true,
          message: 'Installation is already initialized. Please sign in at /login.',
        });
      }
      const session = extractErpSessionFromRequest(req, signingSecret);
      return res.redirect(302, session?.staffId ? '/dashboard' : '/login');
    } catch {
      return next();
    }
  });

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

  app.get('/api/system/setup-status', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const env = getEnv();
    const proj = getFirebaseProjectConfig(firebaseConfigPath, env);
    const state = resolveSystemDatabaseState({
      env,
      firebaseConfigured: proj.configured,
      authorityFilePath,
      credentialStorePath,
      credentialKeyFilePath,
    });

    const sessionServiceAvailable = Boolean(
      signingSecret && (!isProductionNodeEnv(env) || signingSecret.length >= 32)
    );

    const baseReadiness = {
      backendReachable: true,
      authoritativeBackendSelected: Boolean(state.effectiveAuthoritativeBackend && !state.conflict && !state.configError),
      databaseReachable: false,
      databaseInitialized: false,
      authServiceAvailable: false,
      credentialWriterAvailable: false,
      sessionServiceAvailable,
    };

    if (state.configError) {
      return res.status(503).json({
        status: 'config_error',
        provider: state.persistedAuthoritativeBackend || state.authoritativeBackendLock || null,
        bootstrapCompleted: false,
        readiness: baseReadiness,
        code: state.configErrorCode || 'AUTH_CONFIG_UNAVAILABLE',
        message: state.configError,
      });
    }

    if (state.conflict) {
      return res.status(503).json({
        status: 'setup_required',
        provider: null,
        bootstrapCompleted: false,
        readiness: baseReadiness,
        code: 'AUTHORITATIVE_BACKEND_CONFLICT',
        message: 'Both Firebase and MySQL configurations were detected. Select one authoritative backend.',
      });
    }

    if (state.setupRequired || !state.effectiveAuthoritativeBackend) {
      return res.json({
        status: 'setup_required',
        provider: null,
        bootstrapCompleted: false,
        readiness: baseReadiness,
      });
    }

    const provider = state.effectiveAuthoritativeBackend;

    if (provider === 'firestore') {
      try {
        const fsDb = deps.getFirestoreDb
          ? deps.getFirestoreDb()
          : (getAdminFirestore() as unknown as FirestoreAdminLike);
        const installState = await withFirestoreTimeout(
          inspectFirestoreInstallationState(fsDb),
          10000,
          'Timed out inspecting Firestore installation state.'
        );
        const ready = {
          backendReachable: true,
          authoritativeBackendSelected: true,
          databaseReachable: true,
          databaseInitialized: true,
          authServiceAvailable: sessionServiceAvailable,
          credentialWriterAvailable: true,
          sessionServiceAvailable,
        };
        return res.json({
          status: installState.status,
          provider: 'firestore',
          bootstrapCompleted: installState.bootstrapCompleted,
          readiness: ready,
          ...(installState.reason ? { message: installState.reason } : {}),
        });
      } catch (err: any) {
        const isPerm = isFirestoreAdminPermissionError(err);
        return res.status(503).json({
          status: 'backend_unavailable',
          provider: 'firestore',
          bootstrapCompleted: false,
          readiness: baseReadiness,
          code: isPerm ? 'FIRESTORE_ADMIN_IAM_REQUIRED' : 'AUTH_DATABASE_UNAVAILABLE',
          message: isPerm
            ? 'Backend Firestore access requires Cloud IAM permission (roles/datastore.user) on the server runtime service account.'
            : 'Unable to reach Cloud Firestore from the server. Check connectivity and configuration.',
        });
      }
    }

    // Provider: MySQL
    const cfgCheck = buildServerOwnedMysqlConfig({
      bodyConfig: { activeProvider: 'mysql' },
      env,
      credentialStorePath,
      credentialKeyFilePath,
      allowEncryptedStoreRead:
        state.persistedAuthoritativeBackend === 'mysql' ||
        state.authoritativeBackendLock === 'mysql',
    });
    if (!cfgCheck.allowed || !cfgCheck.config) {
      return res.status(503).json({
        status: 'config_error',
        provider: 'mysql',
        bootstrapCompleted: false,
        readiness: baseReadiness,
        code: cfgCheck.code || 'MYSQL_SERVER_NOT_CONFIGURED',
        message: cfgCheck.error || 'Server MySQL configuration is unavailable.',
      });
    }

    let conn: mysql.Connection | null = null;
    try {
      const connector = deps.createConnection || openPinnedMySqlConnection;
      conn = await connector(cfgCheck.config, { includeDatabase: true, env });
      await conn.query('SELECT 1');

      let bootstrapCompleted = false;
      let hasStaff = false;
      let hasCreds = false;
      let hasOtherData = false;

      try {
        const [sealRows]: any = await conn.query(
          'SELECT completed FROM `erp_bootstrap_state` WHERE id = ? LIMIT 1',
          ['singleton']
        );
        bootstrapCompleted = Boolean(sealRows?.[0]?.completed === 1 || sealRows?.[0]?.completed === true);
      } catch (e: any) {
        if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
      }

      try {
        const [rows]: any = await conn.query('SELECT COUNT(*) AS cnt FROM `staff_users`');
        hasStaff = Number(rows?.[0]?.cnt || 0) > 0;
      } catch (e: any) {
        if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
      }

      try {
        const [rows]: any = await conn.query('SELECT COUNT(*) AS cnt FROM `staff_credentials_private`');
        hasCreds = Number(rows?.[0]?.cnt || 0) > 0;
      } catch (e: any) {
        if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
      }

      for (const tbl of ['store_settings', 'sales', 'audit_events']) {
        try {
          const [rows]: any = await conn.query(`SELECT COUNT(*) AS cnt FROM \`${tbl}\``);
          if (Number(rows?.[0]?.cnt || 0) > 0) hasOtherData = true;
        } catch (e: any) {
          if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
        }
      }

      await conn.end();
      conn = null;

      let status: 'fresh_install' | 'initialized' | 'partially_initialized' = 'fresh_install';
      let message: string | undefined;
      if (!bootstrapCompleted && !hasStaff && !hasCreds && !hasOtherData) {
        status = 'fresh_install';
      } else if (hasStaff && hasCreds) {
        status = 'initialized';
      } else {
        status = 'partially_initialized';
        message = 'MySQL database appears partially initialized. Manual recovery verification is required.';
      }

      return res.json({
        status,
        provider: 'mysql',
        bootstrapCompleted,
        readiness: {
          backendReachable: true,
          authoritativeBackendSelected: true,
          databaseReachable: true,
          databaseInitialized: true,
          authServiceAvailable: sessionServiceAvailable,
          credentialWriterAvailable: true,
          sessionServiceAvailable,
        },
        ...(message ? { message } : {}),
      });
    } catch (err: any) {
      if (conn) try { await conn.end(); } catch {}
      return res.status(503).json({
        status: 'backend_unavailable',
        provider: 'mysql',
        bootstrapCompleted: false,
        readiness: baseReadiness,
        code: 'AUTH_DATABASE_UNAVAILABLE',
        message: formatProvisioningMysqlError(err, cfgCheck.config, env),
      });
    }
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
        const candidateFirebaseConfig = req.body?.firebaseConfig;
        let validatedCandidateConfig: ReturnType<typeof validateFirebaseConfigPayload>['config'] | null = null;

        if (candidateFirebaseConfig !== undefined && candidateFirebaseConfig !== null) {
          const alreadyConfiguredFb =
            currentState.firebaseConfigured ||
            currentState.mysqlServerConfigured ||
            Boolean(currentState.persistedAuthoritativeBackend);
          if (isProdActivate && alreadyConfiguredFb && !isAuthorizedActivate) {
            return res.status(403).json({
              success: false,
              code: 'SETUP_ALREADY_CONFIGURED',
              error:
                'Database configuration is already initialized. Super Admin authentication or valid bootstrap secret is required to replace Firebase configuration in production.',
            });
          }

          const validation = validateFirebaseConfigPayload(candidateFirebaseConfig);
          if (!validation.valid || !validation.config) {
            return res.status(400).json({
              success: false,
              code: 'INVALID_FIREBASE_CONFIG',
              error: validation.error || 'Invalid Firebase configuration JSON.',
            });
          }
          validatedCandidateConfig = validation.config;
        }

        if (!validatedCandidateConfig) {
          const effectiveProj = getFirebaseProjectConfig(firebaseConfigPath, env);
          if (!effectiveProj.configured) {
            return res.status(400).json({
              success: false,
              code: 'FIREBASE_NOT_CONFIGURED',
              error:
                effectiveProj.reason ||
                'Firebase project configuration is not valid. Upload or configure valid Firebase credentials first.',
            });
          }
        }

        // Verify real server-side Admin SDK / ADC Firestore connectivity BEFORE writing firebase-applet-config.json or saving authority
        if (deps.verifyFirestoreConnection) {
          const check = await deps.verifyFirestoreConnection();
          if (!check.ok) {
            return res.status(503).json({
              success: false,
              code: check.code || 'AUTH_DATABASE_UNAVAILABLE',
              error:
                check.error ||
                'Backend could not verify Firestore connectivity using the server Admin SDK.',
            });
          }
        } else if (validatedCandidateConfig && !deps.getFirestoreDb) {
          const check = await verifyFirebaseCandidateConnectivity(validatedCandidateConfig, 10000);
          if (!check.ok) {
            return res.status(503).json({
              success: false,
              code: check.code || 'AUTH_DATABASE_UNAVAILABLE',
              error:
                check.error ||
                'Backend could not connect to Cloud Firestore. Verify your Firebase project ID, database ID, and server credentials.',
            });
          }
        } else {
          try {
            const fsDb = deps.getFirestoreDb
              ? deps.getFirestoreDb()
              : (getAdminFirestore() as unknown as FirestoreAdminLike);
            await withFirestoreTimeout(
              fsDb.collection('systemSecurity').doc('bootstrapState').get(),
              10000,
              'Timed out connecting to Cloud Firestore from the server.'
            );
          } catch (fsErr: any) {
            const isTimeout = fsErr?.code === 'FIRESTORE_TIMEOUT';
            const isPerm = !isTimeout && isFirestoreAdminPermissionError(fsErr);
            return res.status(503).json({
              success: false,
              code: isPerm ? 'FIRESTORE_ADMIN_IAM_REQUIRED' : 'AUTH_DATABASE_UNAVAILABLE',
              error: isTimeout
                ? 'Timed out connecting to Cloud Firestore from the server. Verify network access, project ID, and database ID.'
                : isPerm
                ? 'Backend Firestore access requires Cloud IAM permission (roles/datastore.user) on the runtime service account.'
                : 'Backend could not connect to Cloud Firestore. Verify your Firebase project ID, database ID, and server credentials.',
            });
          }
        }

        // Persist firebase-applet-config.json atomically ONLY after Firestore connectivity succeeded
        if (validatedCandidateConfig) {
          try {
            const dir = path.dirname(firebaseConfigPath);
            if (!fs.existsSync(dir)) {
              fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
            }
            const tmpPath = `${firebaseConfigPath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
            try {
              fs.writeFileSync(tmpPath, JSON.stringify(validatedCandidateConfig, null, 2), { encoding: 'utf8', mode: 0o600 });
              fs.renameSync(tmpPath, firebaseConfigPath);
              try { fs.chmodSync(firebaseConfigPath, 0o600); } catch {}
            } catch (writeErr) {
              try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
              throw writeErr;
            }
            resetFirebaseAdminCache();
            deps.onFirebaseConfigured?.();
          } catch (writeErr: any) {
            return res.status(500).json({
              success: false,
              code: 'FIREBASE_CONFIG_WRITE_FAILED',
              error: sanitizeServerErrorMessage(writeErr, 'Failed to save Firebase configuration on server.', env),
            });
          }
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
      const isFirstRunMysqlSetup =
        currentState.setupRequired &&
        !currentState.persistedAuthoritativeBackend &&
        !currentState.firebaseConfigured &&
        !currentState.mysqlServerConfigured &&
        !envLock.backend;
      const cfgCheck = buildServerOwnedMysqlConfig({
        bodyConfig: userConfig,
        authRole: reqSession?.role,
        isBootstrap: bootstrapValid,
        env,
        credentialStorePath,
        credentialKeyFilePath,
        allowFirstRunSetup: isFirstRunMysqlSetup,
        allowEncryptedStoreRead:
          currentState.persistedAuthoritativeBackend === 'mysql' ||
          envLock.backend === 'mysql',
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

      if (isFirstRunMysqlSetup && !dbExists) {
        return res.status(400).json({
          success: false,
          code: 'MYSQL_DATABASE_NOT_FOUND',
          dbExists: false,
          error: `Connected to MySQL server, but database "${cfg.database}" does not exist yet (or your user lacks access). Create it first and retry.`,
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
          {
            env,
            credentialStorePath,
            credentialKeyFilePath,
            allowWithoutSelfHostedFlag: isFirstRunMysqlSetup,
          }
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
