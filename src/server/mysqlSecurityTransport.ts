import dns from 'dns';
import fs from 'fs';
import net from 'net';
import tls from 'tls';
import mysql from 'mysql2/promise';
import {
  buildDevMysqlFallbackDefaults,
  isProductionNodeEnv,
  isSelfHostedDbConfigEnabled,
} from './runtimeConfig';
import { readEncryptedMysqlCredentials } from './mysqlCredentialStore';

export interface ServerOwnedMysqlConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  ssl?: tls.ConnectionOptions;
  connectTimeout: number;
  source: 'server_env' | 'self_hosted_super_admin' | 'self_hosted_encrypted_store' | 'dev_default';
}

export interface DnsLookupEntry {
  address: string;
  family: 4 | 6;
}

export type DnsLookupFn = (host: string) => Promise<DnsLookupEntry[]>;

export const FORBIDDEN_MYSQL_PORTS = new Set<number>([
  20, 21, 22, 23, 25, 53, 80, 443, 110, 143, 445, 2375, 5000, 8080, 8443, 9200,
]);

function normalizeHostString(host: string): string {
  const trimmed = (host || '').trim().toLowerCase();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Expand an IPv6 address (with :: compression) into 8 16-bit integer groups.
 * Returns null if the address is not valid IPv6.
 */
function parseIpv6ToHextets(rawIp: string): number[] | null {
  const clean = normalizeHostString(rawIp.split('%')[0]);
  if (net.isIP(clean) !== 6) return null;

  // Handle embedded IPv4 suffix like ::ffff:127.0.0.1
  let working = clean;
  const lastColon = working.lastIndexOf(':');
  if (lastColon >= 0 && working.slice(lastColon + 1).includes('.')) {
    const ipv4Part = working.slice(lastColon + 1);
    const octets = ipv4Part.split('.').map(Number);
    if (octets.length !== 4 || octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
      return null;
    }
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    working = `${working.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const doubleColonParts = working.split('::');
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0] ? doubleColonParts[0].split(':').filter(Boolean) : [];
  const right = doubleColonParts.length === 2 && doubleColonParts[1]
    ? doubleColonParts[1].split(':').filter(Boolean)
    : [];

  const missing = 8 - (left.length + right.length);
  if (doubleColonParts.length === 1 && missing !== 0) return null;
  if (doubleColonParts.length === 2 && missing < 0) return null;

  const fullParts = [
    ...left,
    ...Array(Math.max(0, missing)).fill('0'),
    ...right,
  ];
  if (fullParts.length !== 8) return null;

  const hextets = fullParts.map((p) => parseInt(p, 16));
  if (hextets.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffff)) return null;
  return hextets;
}

/**
 * Validates any resolved IPv4 or IPv6 address against loopback, RFC1918,
 * link-local, cloud metadata, CGNAT, multicast, and private ULA ranges.
 */
export function isDisallowedIpAddress(rawIp: string): string | null {
  const ip = normalizeHostString(rawIp.split('%')[0]);
  const family = net.isIP(ip);
  if (family === 0) {
    return `Invalid network IP address "${rawIp}".`;
  }

  if (family === 4) {
    const [a, b, c, d] = ip.split('.').map(Number);
    if (a === 0) {
      return `Blocked IPv4 unspecified/this-network address "${ip}".`;
    }
    if (a === 127) {
      return `Blocked IPv4 loopback address "${ip}".`;
    }
    if (a === 10) {
      return `Blocked RFC1918 private network address "${ip}" (10.0.0.0/8).`;
    }
    if (a === 172 && b >= 16 && b <= 31) {
      return `Blocked RFC1918 private network address "${ip}" (172.16.0.0/12).`;
    }
    if (a === 192 && b === 168) {
      return `Blocked RFC1918 private network address "${ip}" (192.168.0.0/16).`;
    }
    if (a === 169 && b === 254) {
      return `Blocked link-local / cloud metadata address "${ip}" (169.254.0.0/16).`;
    }
    if (a === 100 && b >= 64 && b <= 127) {
      return `Blocked shared CGNAT private range "${ip}" (100.64.0.0/10).`;
    }
    if (a >= 224 && a <= 239) {
      return `Blocked multicast IPv4 address "${ip}" (224.0.0.0/4).`;
    }
    if (a >= 240) {
      return `Blocked reserved/broadcast IPv4 address "${ip}".`;
    }
    if (
      (a === 192 && b === 0 && c === 0) ||
      (a === 192 && b === 0 && c === 2) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    ) {
      return `Blocked non-public/documentation IPv4 address "${ip}".`;
    }
    void d;
    return null;
  }

  // IPv6 validation
  const hextets = parseIpv6ToHextets(ip);
  if (!hextets) {
    return `Invalid IPv6 address "${ip}".`;
  }

  const allZeroExceptLast = hextets.slice(0, 7).every((h) => h === 0);
  if (allZeroExceptLast && hextets[7] === 0) {
    return `Blocked IPv6 unspecified address "${ip}" (::).`;
  }
  if (allZeroExceptLast && hextets[7] === 1) {
    return `Blocked IPv6 loopback address "${ip}" (::1).`;
  }

  // IPv4-mapped IPv6 ::ffff:w.x.y.z
  const isV4Mapped =
    hextets[0] === 0 &&
    hextets[1] === 0 &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0 &&
    hextets[5] === 0xffff;
  if (isV4Mapped) {
    const mappedV4 = `${hextets[6] >> 8}.${hextets[6] & 0xff}.${hextets[7] >> 8}.${hextets[7] & 0xff}`;
    return isDisallowedIpAddress(mappedV4);
  }

  // fc00::/7 Unique Local Addresses (private IPv6, includes fd00:ec2::254 cloud metadata)
  if ((hextets[0] & 0xfe00) === 0xfc00) {
    return `Blocked private IPv6 ULA / metadata address "${ip}" (fc00::/7).`;
  }

  // fe80::/10 Link-Local
  if ((hextets[0] & 0xffc0) === 0xfe80) {
    return `Blocked IPv6 link-local address "${ip}" (fe80::/10).`;
  }

  // ff00::/8 Multicast
  if ((hextets[0] & 0xff00) === 0xff00) {
    return `Blocked IPv6 multicast address "${ip}" (ff00::/8).`;
  }

  // 2001:db8::/32 documentation
  if (hextets[0] === 0x2001 && hextets[1] === 0x0db8) {
    return `Blocked documentation IPv6 range "${ip}".`;
  }

  return null;
}

export function isRestrictedHostTextAndPort(host: string, port: number): string | null {
  const h = normalizeHostString(host);
  if (!h) {
    return 'MySQL host is required.';
  }

  if (
    h === 'localhost' ||
    h === 'ip6-localhost' ||
    h === 'ip6-loopback' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h === 'metadata.google.internal' ||
    h.endsWith('.internal') ||
    h.includes('instance-data')
  ) {
    return `Blocked restricted or internal hostname "${host}".`;
  }

  if (
    h.includes('infinityfree.com') ||
    h.includes('epizy.com') ||
    h.includes('byetcluster') ||
    h.includes('rf.gd') ||
    h.includes('000webhost')
  ) {
    return 'InfinityFree Free Hosting blocks remote TCP port 3306 access. Use phpMyAdmin SQL import instead.';
  }

  if (!Number.isInteger(port) || FORBIDDEN_MYSQL_PORTS.has(port) || port < 1024 || port > 65535) {
    return `Invalid or restricted MySQL port: ${port}. Allowed port range is 1024-65535 (excluding reserved service ports).`;
  }

  if (net.isIP(h) !== 0) {
    return isDisallowedIpAddress(h);
  }

  return null;
}

export async function defaultDnsLookup(host: string): Promise<DnsLookupEntry[]> {
  const results = await dns.promises.lookup(host, { all: true });
  return results.map((r) => ({
    address: r.address,
    family: r.family === 6 ? 6 : 4,
  }));
}

export async function resolveAndValidateMySqlDestination(
  host: string,
  port: number,
  options?: {
    dnsLookup?: DnsLookupFn;
    allowPrivateServerHost?: boolean;
  }
): Promise<{
  allowed: boolean;
  originalHost: string;
  pinnedIp?: string;
  port: number;
  error?: string;
  code?: string;
}> {
  const cleanHost = normalizeHostString(host);

  if (options?.allowPrivateServerHost) {
    if (!cleanHost) {
      return {
        allowed: false,
        originalHost: host,
        port,
        code: 'INVALID_HOST',
        error: 'MySQL server host is missing.',
      };
    }
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || FORBIDDEN_MYSQL_PORTS.has(port)) {
      return {
        allowed: false,
        originalHost: host,
        port,
        code: 'SSRF_PORT_BLOCKED',
        error: `Restricted MySQL port ${port}.`,
      };
    }
    if (net.isIP(cleanHost) !== 0) {
      return { allowed: true, originalHost: cleanHost, pinnedIp: cleanHost, port };
    }
    const lookupFn = options?.dnsLookup || defaultDnsLookup;
    const records = await lookupFn(cleanHost);
    if (!records || records.length === 0) {
      return {
        allowed: false,
        originalHost: cleanHost,
        port,
        code: 'DNS_RESOLUTION_FAILED',
        error: `Could not resolve hostname "${cleanHost}".`,
      };
    }
    return { allowed: true, originalHost: cleanHost, pinnedIp: records[0].address, port };
  }

  const staticViolation = isRestrictedHostTextAndPort(cleanHost, port);
  if (staticViolation) {
    return {
      allowed: false,
      originalHost: cleanHost,
      port,
      code: 'SSRF_BLOCKED',
      error: staticViolation,
    };
  }

  if (net.isIP(cleanHost) !== 0) {
    return {
      allowed: true,
      originalHost: cleanHost,
      pinnedIp: cleanHost,
      port,
    };
  }

  let resolved: DnsLookupEntry[];
  try {
    const lookupFn = options?.dnsLookup || defaultDnsLookup;
    resolved = await lookupFn(cleanHost);
  } catch (err: any) {
    return {
      allowed: false,
      originalHost: cleanHost,
      port,
      code: 'SSRF_DNS_RESOLUTION_FAILED',
      error: `DNS lookup failed for MySQL host "${cleanHost}": ${err?.message || 'ENOTFOUND'}`,
    };
  }

  if (!resolved || resolved.length === 0) {
    return {
      allowed: false,
      originalHost: cleanHost,
      port,
      code: 'SSRF_DNS_RESOLUTION_FAILED',
      error: `DNS lookup returned no addresses for MySQL host "${cleanHost}".`,
    };
  }

  for (const record of resolved) {
    const ipViolation = isDisallowedIpAddress(record.address);
    if (ipViolation) {
      return {
        allowed: false,
        originalHost: cleanHost,
        port,
        code: 'SSRF_DNS_PRIVATE_IP',
        error: `SSRF Protection: Host "${cleanHost}" resolved to restricted IP "${record.address}" (${ipViolation}).`,
      };
    }
  }

  const preferred = resolved.find((r) => r.family === 4) || resolved[0];
  return {
    allowed: true,
    originalHost: cleanHost,
    pinnedIp: preferred.address,
    port,
  };
}

export function loadMysqlCaCertificate(env: Record<string, string | undefined> = process.env): string | undefined {
  const inlineOrPath = (env.MYSQL_SSL_CA || '').trim();
  const explicitPath = (env.MYSQL_SSL_CA_PATH || '').trim();

  if (inlineOrPath) {
    if (inlineOrPath.includes('-----BEGIN')) {
      return inlineOrPath.replace(/\\n/g, '\n');
    }
    if (fs.existsSync(inlineOrPath)) {
      return fs.readFileSync(inlineOrPath, 'utf8');
    }
    throw new Error('MYSQL_SSL_CA was set to a path that does not exist.');
  }

  if (explicitPath) {
    if (fs.existsSync(explicitPath)) {
      return fs.readFileSync(explicitPath, 'utf8');
    }
    throw new Error('MYSQL_SSL_CA_PATH was set to a path that does not exist.');
  }

  return undefined;
}

export function buildMysqlTlsConfig(params: {
  sslRequested?: boolean;
  env?: Record<string, string | undefined>;
  originalHost?: string;
}): tls.ConnectionOptions | undefined {
  const env = params.env || process.env;
  const isProd = isProductionNodeEnv(env);
  const envSsl = String(env.MYSQL_SSL || '').trim().toLowerCase();
  const sslEnabled = isProd
    ? envSsl !== 'false'
    : Boolean(params.sslRequested) ||
      envSsl === 'true' ||
      envSsl === '1' ||
      envSsl === 'required';

  if (!sslEnabled) {
    return undefined;
  }

  const ca = loadMysqlCaCertificate(env);
  const rejectUnauthorized = isProd
    ? true
    : env.MYSQL_SSL_REJECT_UNAUTHORIZED === 'false'
    ? false
    : true;

  const tlsOpts: tls.ConnectionOptions = {
    rejectUnauthorized,
    minVersion: 'TLSv1.2',
    ...(ca ? { ca } : {}),
  };

  if (params.originalHost && net.isIP(normalizeHostString(params.originalHost)) === 0) {
    const originalHost = normalizeHostString(params.originalHost);
    tlsOpts.servername = originalHost;
    tlsOpts.checkServerIdentity = (_hostname, cert) => tls.checkServerIdentity(originalHost, cert);
  }

  return tlsOpts;
}

export function buildServerOwnedMysqlConfig(params: {
  bodyConfig?: Record<string, any> | null;
  authRole?: string;
  isBootstrap?: boolean;
  env?: Record<string, string | undefined>;
  credentialStorePath?: string;
  credentialKeyFilePath?: string;
  allowFirstRunSetup?: boolean;
  allowEncryptedStoreRead?: boolean;
}): {
  allowed: boolean;
  config?: ServerOwnedMysqlConfig;
  statusCode?: number;
  code?: string;
  error?: string;
} {
  const env = params.env || process.env;
  const body = params.bodyConfig && typeof params.bodyConfig === 'object' ? params.bodyConfig : {};
  const isProd = isProductionNodeEnv(env);
  const isSelfHostedMode = isSelfHostedDbConfigEnabled(env);

  const hasClientConnOverrides = Boolean(
    (typeof body.host === 'string' && body.host.trim() !== '') ||
      body.port !== undefined ||
      (typeof body.username === 'string' && body.username.trim() !== '') ||
      (typeof body.user === 'string' && body.user.trim() !== '') ||
      (typeof body.password === 'string' && body.password !== '') ||
      (typeof body.databaseName === 'string' && body.databaseName.trim() !== '') ||
      (typeof body.database === 'string' && body.database.trim() !== '') ||
      (typeof body.connectionUri === 'string' && body.connectionUri.trim() !== '') ||
      body.sslMode !== undefined
  );

  // Production ALWAYS terminates inside this branch and NEVER falls through to dev defaults.
  if (isProd) {
    if (hasClientConnOverrides) {
      const canUseFirstRun = Boolean(params.allowFirstRunSetup);
      if (!isSelfHostedMode && !canUseFirstRun) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'CLIENT_MYSQL_CONFIG_FORBIDDEN',
          error:
            'Security Policy: Production clients cannot supply MySQL host, port, username, password, or database overrides. Configure MySQL via server environment variables.',
        };
      }
      const isAuthorizedAdmin =
        params.authRole === 'super_admin' || Boolean(params.isBootstrap) || canUseFirstRun;
      if (!isAuthorizedAdmin) {
        return {
          allowed: false,
          statusCode: 403,
          code: 'SELF_HOSTED_DB_CONFIG_FORBIDDEN',
          error: 'Only an authenticated Super Admin in self-hosted setup mode may specify MySQL connection settings.',
        };
      }
      const host = String(body.host || env.MYSQL_HOST || '').trim();
      const port = Number(body.port || env.MYSQL_PORT || 3306);
      const database = String(body.databaseName || body.database || env.MYSQL_DATABASE || (canUseFirstRun ? '' : 'textile_pos_erp')).trim();
      const user = String(body.username || body.user || env.MYSQL_USER || '').trim();
      const password = String(body.password ?? env.MYSQL_PASSWORD ?? '');
      if (!host || !database || !user || !password || !Number.isInteger(port) || port < 1 || port > 65535) {
        return {
          allowed: false,
          statusCode: 400,
          code: 'MYSQL_SERVER_NOT_CONFIGURED',
          error: 'Self-hosted MySQL configuration requires host, valid port (1–65535), database name, username, and password.',
        };
      }
      const ssl = buildMysqlTlsConfig({ sslRequested: body.sslMode !== false, env, originalHost: host });
      return {
        allowed: true,
        config: {
          host,
          port,
          user,
          password,
          database,
          ssl,
          connectTimeout: 5000,
          source: 'self_hosted_super_admin',
        },
      };
    }

    const host = (env.MYSQL_HOST || '').trim();
    const database = (env.MYSQL_DATABASE || 'textile_pos_erp').trim();
    const user = (env.MYSQL_USER || '').trim();
    const password = env.MYSQL_PASSWORD || '';
    const port = Number(env.MYSQL_PORT || 3306);

    if (!host || !user || !password) {
      if (isSelfHostedMode || params.allowEncryptedStoreRead) {
        const stored = readEncryptedMysqlCredentials({
          env,
          credentialStorePath: params.credentialStorePath,
          credentialKeyFilePath: params.credentialKeyFilePath,
          allowWithoutSelfHostedFlag: Boolean(params.allowEncryptedStoreRead),
        });
        if (stored) {
          const ssl = buildMysqlTlsConfig({
            sslRequested: stored.sslRequested,
            env,
            originalHost: stored.host,
          });
          return {
            allowed: true,
            config: {
              host: stored.host,
              port: stored.port,
              user: stored.user,
              password: stored.password,
              database: stored.database,
              ssl,
              connectTimeout: 5000,
              source: 'self_hosted_encrypted_store',
            },
          };
        }
      }
      return {
        allowed: false,
        statusCode: 503,
        code: 'MYSQL_SERVER_NOT_CONFIGURED',
        error: 'Production MySQL host and credentials are not configured on the server.',
      };
    }

    const ssl = buildMysqlTlsConfig({ env, originalHost: host });
    return {
      allowed: true,
      config: {
        host,
        port,
        user,
        password,
        database,
        ssl,
        connectTimeout: 5000,
        source: 'server_env',
      },
    };
  }

  // Non-production: still enforce ERP_SELF_HOSTED_DB_CONFIG=false so client overrides cannot bypass server policy
  if (hasClientConnOverrides) {
    const canUseFirstRun = Boolean(params.allowFirstRunSetup);
    if (!isSelfHostedMode && !canUseFirstRun) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'CLIENT_MYSQL_CONFIG_FORBIDDEN',
        error:
          'Security Policy: Client-supplied MySQL host, port, username, password, or database overrides are disabled (ERP_SELF_HOSTED_DB_CONFIG=false).',
      };
    }
    const isAuthorizedAdmin =
      params.authRole === 'super_admin' || Boolean(params.isBootstrap) || canUseFirstRun;
    if (!isAuthorizedAdmin) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'SELF_HOSTED_DB_CONFIG_FORBIDDEN',
        error: 'Only an authenticated Super Admin in self-hosted setup mode may specify MySQL connection settings.',
      };
    }
    const devDefaults = buildDevMysqlFallbackDefaults(env);
    const host = String(body.host || (canUseFirstRun ? '' : devDefaults.host)).trim();
    const port = Number(body.port || devDefaults.port || 3306);
    const database = String(
      body.databaseName || body.database || (canUseFirstRun ? '' : devDefaults.database)
    ).trim();
    const user = String(body.username || body.user || (canUseFirstRun ? '' : devDefaults.user)).trim();
    const password = String(body.password ?? (canUseFirstRun ? '' : devDefaults.password));
    if (canUseFirstRun && (!host || !database || !user || !password || !Number.isInteger(port) || port < 1 || port > 65535)) {
      return {
        allowed: false,
        statusCode: 400,
        code: 'MYSQL_SERVER_NOT_CONFIGURED',
        error: 'MySQL setup requires host, valid port (1–65535), database name, username, and password.',
      };
    }
    const ssl = buildMysqlTlsConfig({
      sslRequested: body.sslMode === undefined ? canUseFirstRun : Boolean(body.sslMode),
      env,
      originalHost: host,
    });

    return {
      allowed: true,
      config: {
        host,
        port,
        user,
        password,
        database,
        ssl,
        connectTimeout: 5000,
        source: 'self_hosted_super_admin',
      },
    };
  }

  // No client overrides: use server env if configured, then encrypted self-hosted store, otherwise isolated dev defaults (never reachable in production)
  const devDefaults = buildDevMysqlFallbackDefaults(env);
  const hasServerEnv = Boolean(
    String(env.MYSQL_HOST || '').trim() &&
      String(env.MYSQL_USER || '').trim() &&
      String(env.MYSQL_PASSWORD || '').length > 0
  );
  if (!hasServerEnv && (isSelfHostedMode || params.allowEncryptedStoreRead)) {
    const stored = readEncryptedMysqlCredentials({
      env,
      credentialStorePath: params.credentialStorePath,
      credentialKeyFilePath: params.credentialKeyFilePath,
      allowWithoutSelfHostedFlag: Boolean(params.allowEncryptedStoreRead),
    });
    if (stored) {
      const ssl = buildMysqlTlsConfig({
        sslRequested: stored.sslRequested,
        env,
        originalHost: stored.host,
      });
      return {
        allowed: true,
        config: {
          host: stored.host,
          port: stored.port,
          user: stored.user,
          password: stored.password,
          database: stored.database,
          ssl,
          connectTimeout: 5000,
          source: 'self_hosted_encrypted_store',
        },
      };
    }
  }
  const ssl = buildMysqlTlsConfig({ env, originalHost: devDefaults.host });

  return {
    allowed: true,
    config: {
      host: devDefaults.host,
      port: devDefaults.port,
      user: devDefaults.user,
      password: devDefaults.password,
      database: devDefaults.database,
      ssl,
      connectTimeout: 5000,
      source: hasServerEnv ? 'server_env' : 'dev_default',
    },
  };
}

/**
 * Opens a MySQL connection pinned strictly to the resolved & SSRF-validated IP address
 * while retaining TLS SNI + certificate verification against the original hostname (prevents DNS rebinding).
 */
export async function openPinnedMySqlConnection(
  config: ServerOwnedMysqlConfig,
  options?: {
    multipleStatements?: boolean;
    includeDatabase?: boolean;
    dnsLookup?: DnsLookupFn;
    env?: Record<string, string | undefined>;
    connectFn?: (opts: mysql.ConnectionOptions) => Promise<mysql.Connection>;
  }
): Promise<mysql.Connection> {
  const env = options?.env || process.env;
  const allowPrivateServerHost =
    config.source === 'server_env' && env.MYSQL_ALLOW_PRIVATE_SERVER_HOST === 'true';

  const dest = await resolveAndValidateMySqlDestination(config.host, config.port, {
    dnsLookup: options?.dnsLookup,
    allowPrivateServerHost,
  });

  if (!dest.allowed || !dest.pinnedIp) {
    const err = new Error(dest.error || 'MySQL destination blocked by SSRF policy.') as Error & { code: string };
    err.code = dest.code || 'SSRF_BLOCKED';
    throw err;
  }

  const tlsCfg = config.ssl
    ? {
        ...config.ssl,
        ...(net.isIP(dest.originalHost) === 0
          ? {
              servername: dest.originalHost,
              checkServerIdentity: (_host: string, cert: tls.PeerCertificate) =>
                tls.checkServerIdentity(dest.originalHost, cert),
            }
          : {}),
      }
    : undefined;

  const connOpts: mysql.ConnectionOptions = {
    host: dest.pinnedIp,
    port: dest.port,
    user: config.user,
    password: config.password,
    ...(options?.includeDatabase !== false && config.database ? { database: config.database } : {}),
    ...(tlsCfg ? { ssl: tlsCfg as any } : {}),
    ...(options?.multipleStatements ? { multipleStatements: true } : {}),
    connectTimeout: config.connectTimeout || 5000,
  };

  const connector = options?.connectFn || ((o) => mysql.createConnection(o));
  return connector(connOpts);
}
