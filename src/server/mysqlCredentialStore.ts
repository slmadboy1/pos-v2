import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  isPlaceholderOrWeakSecret,
  isSelfHostedDbConfigEnabled,
} from './runtimeConfig';

export interface PersistedSelfHostedMysqlCredentials {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  sslRequested: boolean;
  updatedAt: string;
  updatedBy?: string;
}

interface EncryptedCredentialEnvelope {
  version: 1;
  algorithm: 'aes-256-gcm';
  iv: string;
  authTag: string;
  ciphertext: string;
  updatedAt: string;
}

const HKDF_SALT = Buffer.from('razt-erp-mysql-credential-store-salt-v1', 'utf8');
const HKDF_INFO = Buffer.from('razt-erp-mysql-aes-256-gcm-v1', 'utf8');
const GCM_AAD = Buffer.from('razt-erp-mysql-credentials-envelope-v1', 'utf8');

export function getDefaultCredentialStorePath(
  env: Record<string, string | undefined> = process.env
): string {
  const configured = String(env.ERP_CREDENTIAL_STORE_PATH || '').trim();
  return configured || path.join(process.cwd(), 'data', 'erp-mysql-credentials.enc.json');
}

export function getConfiguredCredentialKeyFilePath(
  env: Record<string, string | undefined> = process.env,
  explicitKeyFilePath?: string
): string | undefined {
  const candidate = String(explicitKeyFilePath || env.ERP_CREDENTIAL_KEY_FILE || '').trim();
  return candidate || undefined;
}

/**
 * Resolves the encryption key from a location strictly separate from the encrypted credential store
 * and authority file (`ERP_CREDENTIAL_ENCRYPTION_KEY` env var / secret manager or `ERP_CREDENTIAL_KEY_FILE`).
 */
export function resolveCredentialStoreKey(opts?: {
  env?: Record<string, string | undefined>;
  credentialStorePath?: string;
  credentialKeyFilePath?: string;
}): {
  ok: boolean;
  key?: Buffer;
  source?: 'env' | 'key_file';
  code?: string;
  error?: string;
} {
  const env = opts?.env || process.env;
  const storePath = path.resolve(opts?.credentialStorePath || getDefaultCredentialStorePath(env));
  const rawEnvKey = String(env.ERP_CREDENTIAL_ENCRYPTION_KEY || '').trim();

  if (rawEnvKey) {
    if (rawEnvKey.length < 32 || isPlaceholderOrWeakSecret(rawEnvKey)) {
      return {
        ok: false,
        code: 'CREDENTIAL_ENCRYPTION_KEY_WEAK',
        error:
          'ERP_CREDENTIAL_ENCRYPTION_KEY must be at least 32 high-entropy non-placeholder characters.',
      };
    }
    const derived = Buffer.from(
      crypto.hkdfSync('sha256', Buffer.from(rawEnvKey, 'utf8'), HKDF_SALT, HKDF_INFO, 32)
    );
    return { ok: true, key: derived, source: 'env' };
  }

  const keyFilePath = getConfiguredCredentialKeyFilePath(env, opts?.credentialKeyFilePath);
  if (keyFilePath) {
    const resolvedKeyPath = path.resolve(keyFilePath);
    if (resolvedKeyPath === storePath) {
      return {
        ok: false,
        code: 'CREDENTIAL_KEY_SEPARATION_VIOLATION',
        error:
          'ERP_CREDENTIAL_KEY_FILE must be stored separately from the encrypted credential store file.',
      };
    }
    if (!fs.existsSync(resolvedKeyPath)) {
      return {
        ok: false,
        code: 'CREDENTIAL_ENCRYPTION_KEY_MISSING',
        error: `Configured ERP_CREDENTIAL_KEY_FILE does not exist at "${resolvedKeyPath}".`,
      };
    }
    const rawFileKey = fs.readFileSync(resolvedKeyPath, 'utf8').trim();
    if (rawFileKey.length < 32 || isPlaceholderOrWeakSecret(rawFileKey)) {
      return {
        ok: false,
        code: 'CREDENTIAL_ENCRYPTION_KEY_WEAK',
        error:
          'Credential encryption key file must contain at least 32 high-entropy non-placeholder characters.',
      };
    }
    const derived = Buffer.from(
      crypto.hkdfSync('sha256', Buffer.from(rawFileKey, 'utf8'), HKDF_SALT, HKDF_INFO, 32)
    );
    return { ok: true, key: derived, source: 'key_file' };
  }

  return {
    ok: false,
    code: 'CREDENTIAL_ENCRYPTION_KEY_MISSING',
    error:
      'Self-hosted MySQL credential persistence requires ERP_CREDENTIAL_ENCRYPTION_KEY (or separate ERP_CREDENTIAL_KEY_FILE) configured on the server.',
  };
}

export function writeEncryptedMysqlCredentials(
  creds: {
    host: string;
    port: number;
    user: string;
    password: string;
    database: string;
    sslRequested?: boolean;
    updatedBy?: string;
  },
  opts?: {
    env?: Record<string, string | undefined>;
    credentialStorePath?: string;
    credentialKeyFilePath?: string;
    allowWithoutSelfHostedFlag?: boolean;
  }
): { ok: boolean; storePath?: string; code?: string; error?: string } {
  const env = opts?.env || process.env;
  if (!isSelfHostedDbConfigEnabled(env) && !opts?.allowWithoutSelfHostedFlag) {
    return {
      ok: false,
      code: 'CLIENT_MYSQL_CONFIG_FORBIDDEN',
      error: 'Cannot persist self-hosted MySQL credentials while ERP_SELF_HOSTED_DB_CONFIG is disabled.',
    };
  }

  const host = String(creds.host || '').trim();
  const user = String(creds.user || '').trim();
  const password = String(creds.password || '');
  const database = String(creds.database || '').trim();
  const port = Number(creds.port || 3306);

  if (!host || !user || !database || typeof creds.password !== 'string') {
    return {
      ok: false,
      code: 'MYSQL_SERVER_NOT_CONFIGURED',
      error: 'Host, database, and username are required to store MySQL credentials.',
    };
  }

  const keyRes = resolveCredentialStoreKey(opts);
  if (!keyRes.ok || !keyRes.key) {
    return {
      ok: false,
      code: keyRes.code || 'CREDENTIAL_ENCRYPTION_KEY_MISSING',
      error: keyRes.error || 'Encryption key unavailable for self-hosted MySQL credential store.',
    };
  }

  const storePath = path.resolve(opts?.credentialStorePath || getDefaultCredentialStorePath(env));
  const payload: PersistedSelfHostedMysqlCredentials = {
    host,
    port,
    user,
    password,
    database,
    sslRequested: creds.sslRequested !== false,
    updatedAt: new Date().toISOString(),
    ...(creds.updatedBy ? { updatedBy: String(creds.updatedBy) } : {}),
  };

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyRes.key, iv);
  cipher.setAAD(GCM_AAD);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  const envelope: EncryptedCredentialEnvelope = {
    version: 1,
    algorithm: 'aes-256-gcm',
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
    updatedAt: payload.updatedAt,
  };

  const dir = path.dirname(storePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const tmpPath = `${storePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(envelope, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, storePath);
    try {
      fs.chmodSync(storePath, 0o600);
    } catch {}
  } catch (err: any) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    return {
      ok: false,
      code: 'CREDENTIAL_STORE_WRITE_ERROR',
      error: `Failed to atomically write encrypted MySQL credential store: ${err?.code || 'IO_ERROR'}.`,
    };
  }

  return { ok: true, storePath };
}

export type EncryptedCredentialReadResult =
  | {
      status: 'ok';
      creds: PersistedSelfHostedMysqlCredentials;
      source: 'env_encrypted' | 'file';
    }
  | { status: 'missing' }
  | { status: 'error'; code: string; error: string };

function decryptCredentialEnvelopeRaw(
  raw: string,
  key: Buffer,
  source: 'env_encrypted' | 'file'
): EncryptedCredentialReadResult {
  if (!raw || !raw.trim()) {
    return {
      status: 'error',
      code: 'CREDENTIAL_STORE_CORRUPT',
      error: 'Encrypted MySQL credential store is empty or unreadable.',
    };
  }
  let envelope: Partial<EncryptedCredentialEnvelope>;
  try {
    envelope = JSON.parse(raw) as Partial<EncryptedCredentialEnvelope>;
  } catch {
    return {
      status: 'error',
      code: 'CREDENTIAL_STORE_CORRUPT',
      error: 'Encrypted MySQL credential store envelope is malformed JSON.',
    };
  }

  if (
    envelope.version !== 1 ||
    envelope.algorithm !== 'aes-256-gcm' ||
    typeof envelope.iv !== 'string' ||
    typeof envelope.authTag !== 'string' ||
    typeof envelope.ciphertext !== 'string'
  ) {
    return {
      status: 'error',
      code: 'CREDENTIAL_STORE_CORRUPT',
      error: 'Encrypted MySQL credential store envelope failed schema verification.',
    };
  }

  try {
    const iv = Buffer.from(envelope.iv, 'base64');
    const authTag = Buffer.from(envelope.authTag, 'base64');
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64');

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(GCM_AAD);
    decipher.setAuthTag(authTag);

    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plaintext) as Partial<PersistedSelfHostedMysqlCredentials>;

    const host = String(parsed.host || '').trim();
    const user = String(parsed.user || '').trim();
    const password = typeof parsed.password === 'string' ? parsed.password : '';
    const database = String(parsed.database || '').trim();
    const port = Number(parsed.port || 3306);

    if (!host || !user || !database || typeof parsed.password !== 'string' || !Number.isInteger(port)) {
      return {
        status: 'error',
        code: 'CREDENTIAL_STORE_CORRUPT',
        error: 'Decrypted MySQL credential payload is incomplete or invalid.',
      };
    }

    return {
      status: 'ok',
      source,
      creds: {
        host,
        port,
        user,
        password,
        database,
        sslRequested: parsed.sslRequested !== false,
        updatedAt: String(parsed.updatedAt || envelope.updatedAt || ''),
        ...(parsed.updatedBy ? { updatedBy: String(parsed.updatedBy) } : {}),
      },
    };
  } catch {
    return {
      status: 'error',
      code: 'CREDENTIAL_STORE_DECRYPT_FAILED',
      error:
        'Failed to decrypt MySQL credential store (key mismatch or tampered ciphertext). Failing closed.',
    };
  }
}

export function readEncryptedMysqlCredentialsDetailed(opts?: {
  env?: Record<string, string | undefined>;
  credentialStorePath?: string;
  credentialKeyFilePath?: string;
  allowWithoutSelfHostedFlag?: boolean;
}): EncryptedCredentialReadResult {
  const env = opts?.env || process.env;
  if (!isSelfHostedDbConfigEnabled(env) && !opts?.allowWithoutSelfHostedFlag) {
    return { status: 'missing' };
  }

  // Stateless secret-manager persistence: base64-encoded AES-256-GCM envelope JSON
  // (still strictly encrypted with separate ERP_CREDENTIAL_ENCRYPTION_KEY / key file).
  const rawEnvEnvelopeB64 = String(env.ERP_ENCRYPTED_MYSQL_CREDENTIALS_B64 || '').trim();
  const storePath = path.resolve(opts?.credentialStorePath || getDefaultCredentialStorePath(env));

  if (rawEnvEnvelopeB64) {
    const keyRes = resolveCredentialStoreKey({
      env,
      credentialStorePath: storePath,
      credentialKeyFilePath: opts?.credentialKeyFilePath,
    });
    if (!keyRes.ok || !keyRes.key) {
      return {
        status: 'error',
        code: keyRes.code || 'CREDENTIAL_ENCRYPTION_KEY_MISSING',
        error:
          keyRes.error ||
          'Encryption key unavailable for ERP_ENCRYPTED_MYSQL_CREDENTIALS_B64.',
      };
    }
    let decoded: string;
    try {
      decoded = Buffer.from(rawEnvEnvelopeB64, 'base64').toString('utf8');
    } catch {
      return {
        status: 'error',
        code: 'CREDENTIAL_STORE_CORRUPT',
        error: 'ERP_ENCRYPTED_MYSQL_CREDENTIALS_B64 is not valid base64.',
      };
    }
    return decryptCredentialEnvelopeRaw(decoded, keyRes.key, 'env_encrypted');
  }

  let fileExists = false;
  try {
    fs.accessSync(storePath, fs.constants.F_OK);
    fileExists = true;
  } catch (err: any) {
    if (err?.code === 'ENOENT') {
      return { status: 'missing' };
    }
    return {
      status: 'error',
      code: 'CREDENTIAL_STORE_READ_ERROR',
      error: `Encrypted MySQL credential store is inaccessible (${err?.code || 'IO_ERROR'}). Failing closed.`,
    };
  }
  if (!fileExists) return { status: 'missing' };

  const keyRes = resolveCredentialStoreKey({
    env,
    credentialStorePath: storePath,
    credentialKeyFilePath: opts?.credentialKeyFilePath,
  });
  if (!keyRes.ok || !keyRes.key) {
    return {
      status: 'error',
      code: keyRes.code || 'CREDENTIAL_ENCRYPTION_KEY_MISSING',
      error:
        keyRes.error ||
        'Encryption key unavailable for existing encrypted MySQL credential store. Failing closed.',
    };
  }

  let raw: string;
  try {
    raw = fs.readFileSync(storePath, 'utf8');
  } catch (err: any) {
    return {
      status: 'error',
      code: 'CREDENTIAL_STORE_READ_ERROR',
      error: `Failed to read encrypted MySQL credential store (${err?.code || 'IO_ERROR'}). Failing closed.`,
    };
  }

  return decryptCredentialEnvelopeRaw(raw, keyRes.key, 'file');
}

export function readEncryptedMysqlCredentials(opts?: {
  env?: Record<string, string | undefined>;
  credentialStorePath?: string;
  credentialKeyFilePath?: string;
  allowWithoutSelfHostedFlag?: boolean;
}): PersistedSelfHostedMysqlCredentials | null {
  const res = readEncryptedMysqlCredentialsDetailed(opts);
  return res.status === 'ok' ? res.creds : null;
}

export function hasPersistedEncryptedMysqlCredentials(opts?: {
  env?: Record<string, string | undefined>;
  credentialStorePath?: string;
  credentialKeyFilePath?: string;
}): boolean {
  return readEncryptedMysqlCredentialsDetailed(opts).status === 'ok';
}

export function clearEncryptedMysqlCredentials(opts?: {
  env?: Record<string, string | undefined>;
  credentialStorePath?: string;
}): void {
  const env = opts?.env || process.env;
  const storePath = path.resolve(opts?.credentialStorePath || getDefaultCredentialStorePath(env));
  try {
    if (fs.existsSync(storePath)) {
      fs.unlinkSync(storePath);
    }
  } catch {}
}
