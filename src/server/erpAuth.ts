import crypto from 'crypto';
import express from 'express';
import mysql from 'mysql2/promise';
import { MySqlAuthContext, VALID_STAFF_ROLES } from '../utils/mysqlSecurityPolicy';
import { isPlaceholderOrWeakSecret } from './runtimeConfig';

export type SensitiveActionType =
  | 'discount_override'
  | 'price_override'
  | 'refund_return'
  | 'sale_void'
  | 'stock_adjustment'
  | 'cash_operation'
  | 'supplier_payment'
  | 'credit_limit_change'
  | 'user_management'
  | 'period_close'
  | 'grn_receive'
  | 'transfer_dispatch'
  | 'transfer_receive'
  | 'tailoring_consume'
  | 'journal_post';

export interface ErpSessionUser {
  staffId: string;
  username: string;
  name?: string;
  role: string;
  assignedLocationId: string;
  sessionVersion?: number;
  rememberMe?: boolean;
  lastActivityAt?: number;
  iat: number;
  exp: number;
}

export interface ErpOverrideClaims {
  overrideId: string;
  approverId: string;
  approverName: string;
  approverRole: string;
  action: SensitiveActionType | string;
  branchId: string;
  requestedByStaffId?: string;
  targetId?: string;
  maxAmount?: number;
  iat: number;
  exp: number;
}

const SESSION_COOKIE_NAME = 'razt_erp_session';
export const SESSION_IDLE_TTL_MS = 5 * 60 * 60 * 1000; // 5 hours inactivity timeout
export const SESSION_REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days remember-me TTL
export const SESSION_REFRESH_INTERVAL_MS = 5 * 60 * 1000; // slide server token at most every 5m
const OVERRIDE_TTL_MS = 2 * 60 * 1000;

// Negative optimization cache ONLY (bounded to last 5000 entries).
// NEVER grants authorization or acts as a second source of truth:
// persistent DB records in sync_idempotency_keys / syncIdempotencyKeys remain the sole authoritative replay-protection store.
const consumedOverrides = new Set<string>();

export function clearOverrideMemoryCacheForTest(): void {
  consumedOverrides.clear();
}

function b64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function b64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

export function hashSecretScrypt(secret: string, providedSalt?: string): { hash: string; salt: string } {
  const salt = providedSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 32).toString('hex');
  return { hash: `scrypt$${salt}$${derived}`, salt };
}

export function verifySecretAgainstStoredHash(
  secret: string,
  storedHash?: string | null,
  fallbackSalt?: string | null
): boolean {
  if (!secret || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length === 3) {
    const [scheme, salt, hexDigest] = parts;
    if (!salt || !hexDigest) return false;

    if (scheme === 'scrypt') {
      const derived = crypto.scryptSync(secret, salt, 32);
      const expected = Buffer.from(hexDigest, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    }
    if (scheme === 'sha256') {
      const derived = crypto.createHash('sha256').update(`${salt}:${secret}`).digest();
      const expected = Buffer.from(hexDigest, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    }
    return false;
  }

  // Support bare SHA-256 hex digest paired with a separate credentialSalt column
  if (fallbackSalt && /^[0-9a-f]{64}$/i.test(storedHash)) {
    const derived = crypto.createHash('sha256').update(`${fallbackSalt}:${secret}`).digest();
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
  return false;
}

export function isLegacySha256Hash(
  storedHash?: string | null,
  fallbackSalt?: string | null
): boolean {
  if (!storedHash || typeof storedHash !== 'string') return false;
  if (storedHash.startsWith('sha256$')) return true;
  if (fallbackSalt && /^[0-9a-f]{64}$/i.test(storedHash)) return true;
  return false;
}

function preserveLegacyHashFormat(
  storedHash?: string | null,
  fallbackSalt?: string | null
): string | null {
  if (!storedHash || typeof storedHash !== 'string') return null;
  if (storedHash.startsWith('scrypt$') || storedHash.startsWith('sha256$')) {
    return storedHash;
  }
  if (fallbackSalt && /^[0-9a-f]{64}$/i.test(storedHash)) {
    return `sha256$${fallbackSalt}$${storedHash}`;
  }
  return storedHash;
}

export function signErpToken(payload: Record<string, any>, secret: string): string {
  const body = b64UrlEncode(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');
  return `${body}.${sig}`;
}

export function verifyErpToken<T = Record<string, any>>(rawToken: string, secret: string): T | null {
  if (!rawToken || !rawToken.includes('.')) return null;
  const [body, sig] = rawToken.split('.');
  if (!body || !sig) return null;
  try {
    const expected = crypto.createHmac('sha256', secret).update(body).digest('hex');
    const a = Buffer.from(sig, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(b64UrlDecode(body)) as T & { exp?: number };
    if (parsed.exp && Date.now() > Number(parsed.exp)) return null;
    return parsed;
  } catch {
    return null;
  }
}

const MAX_COOKIE_HEADER_BYTES = 8192;
const MAX_COOKIE_VALUE_BYTES = 4096;
const MAX_COOKIE_NAME_BYTES = 128;
const FORBIDDEN_COOKIE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CONTROL_CHAR_OR_SEMI_RE = /[\x00-\x1f\x7f;]/;

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  if (cookieHeader.length > MAX_COOKIE_HEADER_BYTES) return out;

  let sessionCookieCount = 0;
  let sessionCookieInvalid = false;

  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key || key.length > MAX_COOKIE_NAME_BYTES || FORBIDDEN_COOKIE_KEYS.has(key)) {
      continue;
    }
    if (key === SESSION_COOKIE_NAME) {
      sessionCookieCount += 1;
      if (sessionCookieCount > 1) {
        sessionCookieInvalid = true;
        delete out[SESSION_COOKIE_NAME];
        continue;
      }
    }
    if (rawVal.length > MAX_COOKIE_VALUE_BYTES) {
      if (key === SESSION_COOKIE_NAME) sessionCookieInvalid = true;
      continue;
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawVal);
    } catch {
      if (key === SESSION_COOKIE_NAME) sessionCookieInvalid = true;
      continue;
    }
    if (CONTROL_CHAR_OR_SEMI_RE.test(decoded)) {
      if (key === SESSION_COOKIE_NAME) sessionCookieInvalid = true;
      continue;
    }
    if (key === SESSION_COOKIE_NAME && sessionCookieInvalid) {
      continue;
    }
    out[key] = decoded;
  }

  if (sessionCookieInvalid) {
    delete out[SESSION_COOKIE_NAME];
  }
  return out;
}

export function setSessionCookie(
  res: express.Response,
  token: string,
  opts?: { rememberMe?: boolean }
): void {
  const ttlMs = opts?.rememberMe ? SESSION_REMEMBER_TTL_MS : SESSION_IDLE_TTL_MS;
  const cookieParts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=None',
    'Secure',
    'Partitioned',
    `Max-Age=${Math.floor(ttlMs / 1000)}`,
  ];
  res.setHeader('Set-Cookie', cookieParts.join('; '));
}

export function clearSessionCookie(res: express.Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=0`
  );
}

export function extractErpSessionFromRequest(
  req: express.Request,
  signingSecret: string
): ErpSessionUser | null {
  const authHeader = String(req.headers['authorization'] || '');
  const altHeader = String(req.headers['x-terminal-session'] || '');
  const cookies = parseCookies(req.headers.cookie);

  const candidate = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : altHeader.trim() || cookies[SESSION_COOKIE_NAME] || '';

  if (!candidate) return null;
  const decoded = verifyErpToken<ErpSessionUser>(candidate, signingSecret);
  if (!decoded || !decoded.staffId || !decoded.role) return null;
  if (!VALID_STAFF_ROLES.includes(decoded.role as any)) return null;
  if (!decoded.rememberMe && decoded.lastActivityAt) {
    if (Date.now() - Number(decoded.lastActivityAt) > SESSION_IDLE_TTL_MS) {
      return null;
    }
  }
  return decoded;
}

export function toMySqlAuthContext(session: ErpSessionUser | null): MySqlAuthContext {
  if (!session) return { authenticated: false, role: 'guest' };
  return {
    authenticated: true,
    staffId: session.staffId,
    role: session.role,
    assignedLocationId: session.assignedLocationId,
  };
}

export const ROLE_PERMISSION_MATRIX: Record<string, ReadonlySet<SensitiveActionType>> = {
  super_admin: new Set<SensitiveActionType>([
    'discount_override',
    'price_override',
    'refund_return',
    'sale_void',
    'stock_adjustment',
    'cash_operation',
    'supplier_payment',
    'credit_limit_change',
    'user_management',
    'period_close',
    'grn_receive',
    'transfer_dispatch',
    'transfer_receive',
    'tailoring_consume',
    'journal_post',
  ]),
  branch_admin: new Set<SensitiveActionType>([
    'discount_override',
    'price_override',
    'refund_return',
    'sale_void',
    'stock_adjustment',
    'cash_operation',
    'supplier_payment',
    'credit_limit_change',
    'period_close',
    'grn_receive',
    'transfer_dispatch',
    'transfer_receive',
    'tailoring_consume',
  ]),
  store_manager: new Set<SensitiveActionType>([
    'discount_override',
    'price_override',
    'refund_return',
    'sale_void',
    'stock_adjustment',
    'cash_operation',
    'supplier_payment',
    'credit_limit_change',
    'grn_receive',
    'transfer_dispatch',
    'transfer_receive',
    'tailoring_consume',
  ]),
  accountant: new Set<SensitiveActionType>([
    'cash_operation',
    'supplier_payment',
    'credit_limit_change',
    'period_close',
    'journal_post',
  ]),
  inventory_manager: new Set<SensitiveActionType>([
    'stock_adjustment',
    'grn_receive',
    'transfer_dispatch',
    'transfer_receive',
  ]),
  cashier: new Set<SensitiveActionType>(['cash_operation']),
  wholesale_manager: new Set<SensitiveActionType>(['discount_override', 'credit_limit_change']),
  cutting_master: new Set<SensitiveActionType>(['tailoring_consume', 'stock_adjustment']),
  tailor_master: new Set<SensitiveActionType>(['tailoring_consume']),
  auditor: new Set<SensitiveActionType>([]),
  staff: new Set<SensitiveActionType>([]),
};

export function rolePermitsAction(role: string, action: SensitiveActionType): boolean {
  const perms = ROLE_PERMISSION_MATRIX[role];
  return Boolean(perms && perms.has(action));
}

/**
 * Normalizes assignedLocationId fail-closed: only `super_admin` defaults to `'all'`.
 * Every other role with a missing/null/empty branch assignment resolves to `''` (deny).
 */
export function normalizeAssignedBranch(
  role: string | undefined | null,
  rawBranch: unknown
): string {
  const clean = typeof rawBranch === 'string' ? rawBranch.trim() : '';
  if (clean) return clean;
  return role === 'super_admin' ? 'all' : '';
}

export function userHasBranchAccess(session: ErpSessionUser, branchId: string): boolean {
  const assigned = typeof session.assignedLocationId === 'string' ? session.assignedLocationId.trim() : '';
  const isGlobalUser =
    session.role === 'super_admin' ||
    ((session.role === 'accountant' || session.role === 'auditor') && assigned === 'all');
  if (isGlobalUser) {
    return true;
  }
  if (!assigned) {
    // Fail-closed: missing/null/undefined/empty assignedLocationId NEVER grants access
    return false;
  }
  if (!branchId || branchId === 'all') {
    return false;
  }
  return assigned === branchId;
}

export function issueSessionTokenForUser(
  user: {
    id: string;
    username: string;
    name?: string;
    role: string;
    assignedLocationId?: string;
    sessionVersion?: number;
  },
  signingSecret: string,
  opts?: { rememberMe?: boolean; expOverride?: number }
): string {
  const now = Date.now();
  const rememberMe = opts?.rememberMe === true;
  const ttlMs = rememberMe ? SESSION_REMEMBER_TTL_MS : SESSION_IDLE_TTL_MS;
  const exp =
    opts?.expOverride && Number.isFinite(opts.expOverride) && opts.expOverride > now
      ? Math.floor(opts.expOverride)
      : now + ttlMs;
  return signErpToken(
    {
      staffId: user.id,
      username: user.username,
      name: user.name || user.username,
      role: user.role,
      assignedLocationId: normalizeAssignedBranch(user.role, user.assignedLocationId),
      sessionVersion: Number(user.sessionVersion ?? 1) || 1,
      rememberMe,
      lastActivityAt: now,
      iat: now,
      exp,
    },
    signingSecret
  );
}

export function issueOverrideToken(
  approver: { id: string; name?: string; role: string; assignedLocationId?: string },
  action: SensitiveActionType | string,
  branchId: string,
  signingSecret: string,
  bindings?: { requestedByStaffId?: string; targetId?: string; maxAmount?: number }
): string {
  const now = Date.now();
  const approverBranch = normalizeAssignedBranch(approver.role, approver.assignedLocationId);
  const isGlobalApprover =
    approver.role === 'super_admin' ||
    ((approver.role === 'accountant' || approver.role === 'auditor') && approverBranch === 'all');
  const scopedBranch =
    branchId && branchId !== 'all'
      ? branchId
      : isGlobalApprover
      ? 'all'
      : approverBranch || 'unassigned';
  return signErpToken(
    {
      overrideId: `ovr_${crypto.randomBytes(8).toString('hex')}`,
      approverId: approver.id,
      approverName: approver.name || approver.id,
      approverRole: approver.role,
      action,
      branchId: scopedBranch,
      ...(bindings?.requestedByStaffId ? { requestedByStaffId: bindings.requestedByStaffId } : {}),
      ...(bindings?.targetId ? { targetId: bindings.targetId } : {}),
      ...(bindings?.maxAmount !== undefined && Number.isFinite(Number(bindings.maxAmount))
        ? { maxAmount: Number(bindings.maxAmount) }
        : {}),
      iat: now,
      exp: now + OVERRIDE_TTL_MS,
    },
    signingSecret
  );
}

export function verifyOverrideTokenClaims(
  token: string,
  expectedAction: SensitiveActionType,
  expectedBranchId: string,
  signingSecret: string,
  context?: { requestingStaffId?: string; targetId?: string; amount?: number }
): { valid: boolean; claims?: ErpOverrideClaims; reason?: string } {
  const claims = verifyErpToken<ErpOverrideClaims>(token, signingSecret);
  if (!claims || !claims.overrideId) {
    return { valid: false, reason: 'Invalid or expired manager override token.' };
  }
  if (consumedOverrides.has(claims.overrideId)) {
    return { valid: false, reason: 'Override token was already used.' };
  }
  if (claims.action !== expectedAction) {
    return { valid: false, reason: `Override token was issued for "${claims.action}", not "${expectedAction}".` };
  }
  if (claims.branchId !== 'all' && expectedBranchId && claims.branchId !== expectedBranchId) {
    return { valid: false, reason: 'Override token branch does not match transaction branch.' };
  }
  if (!rolePermitsAction(claims.approverRole, expectedAction)) {
    return { valid: false, reason: `Approver role "${claims.approverRole}" cannot authorize "${expectedAction}".` };
  }
  if (context?.requestingStaffId && claims.approverId === context.requestingStaffId) {
    return {
      valid: false,
      reason: 'Self-approval override tokens are forbidden.',
    };
  }
  if (
    claims.requestedByStaffId &&
    context?.requestingStaffId &&
    claims.requestedByStaffId !== context.requestingStaffId
  ) {
    return {
      valid: false,
      reason: 'Override token was issued for a different operator session.',
    };
  }
  if (claims.targetId && context?.targetId && claims.targetId !== context.targetId) {
    return {
      valid: false,
      reason: `Override token was issued for target "${claims.targetId}", not "${context.targetId}".`,
    };
  }
  if (
    claims.maxAmount !== undefined &&
    context?.amount !== undefined &&
    Number(context.amount) > Number(claims.maxAmount) + 0.05
  ) {
    return {
      valid: false,
      reason: `Transaction amount (${Number(context.amount).toFixed(2)}) exceeds authorized override limit (${Number(claims.maxAmount).toFixed(2)}).`,
    };
  }
  return { valid: true, claims };
}

export function markOverrideConsumedInMemory(overrideId: string): void {
  if (!overrideId) return;
  consumedOverrides.add(overrideId);
  if (consumedOverrides.size > 5000) {
    const first = consumedOverrides.values().next().value;
    if (first) consumedOverrides.delete(first);
  }
}

/**
 * @deprecated Test-only volatile single-use helper.
 * Production ERP routes MUST use DB-atomic `consumeOverrideTokenPersistent` or `verifyAndConsumeOverrideAdminTx`.
 */
export function consumeOverrideToken(
  token: string,
  expectedAction: SensitiveActionType,
  expectedBranchId: string,
  signingSecret: string
): { valid: boolean; claims?: ErpOverrideClaims; reason?: string } {
  if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'production') {
    return {
      valid: false,
      reason: 'OVERRIDE_PERSISTENCE_REQUIRED: Volatile in-memory override consumption is forbidden in production.',
    };
  }
  const check = verifyOverrideTokenClaims(token, expectedAction, expectedBranchId, signingSecret);
  if (!check.valid || !check.claims) {
    return check;
  }
  markOverrideConsumedInMemory(check.claims.overrideId);
  return check;
}

/**
 * DB-persistent single-use override token consumption backed by `sync_idempotency_keys`
 * inside the active SQL transaction. Fails CLOSED if the persistent replay store is
 * missing or errors so overrides never downgrade to volatile memory-only protection.
 */
export async function consumeOverrideTokenPersistent(
  conn: mysql.Connection,
  token: string,
  expectedAction: SensitiveActionType,
  expectedBranchId: string,
  signingSecret: string,
  context?: { requestingStaffId?: string; targetId?: string; amount?: number }
): Promise<{ valid: boolean; claims?: ErpOverrideClaims; reason?: string }> {
  const check = verifyOverrideTokenClaims(
    token,
    expectedAction,
    expectedBranchId,
    signingSecret,
    context
  );
  if (!check.valid || !check.claims) {
    return check;
  }
  const ovrKey = `ovr_${check.claims.overrideId}`;
  try {
    await conn.query(
      'INSERT INTO `sync_idempotency_keys` (idempotencyKey, operationType, status, resultDocId, processedAt) VALUES (?, ?, ?, ?, ?)',
      [ovrKey, `override_${expectedAction}`, 'consumed', check.claims.approverId, new Date().toISOString()]
    );
  } catch (err: any) {
    if (err?.code === 'ER_DUP_ENTRY') {
      markOverrideConsumedInMemory(check.claims.overrideId);
      return { valid: false, reason: 'Override token was already used.' };
    }
    if (err?.code === 'ER_NO_SUCH_TABLE') {
      return {
        valid: false,
        reason:
          'OVERRIDE_PERSISTENCE_UNAVAILABLE: Persistent override replay-protection store (sync_idempotency_keys) is unavailable.',
      };
    }
    return {
      valid: false,
      reason: `OVERRIDE_PERSISTENCE_ERROR: Failed to record single-use override atomically (${err?.message || 'database error'}).`,
    };
  }
  return check;
}

export interface LiveMySqlStaffRecord {
  id: string;
  username: string;
  name: string;
  role: string;
  assignedLocationId: string;
  active: boolean;
  sessionVersion: number;
  isDummyAdmin?: boolean;
}

/**
 * Re-resolves a staff user directly from MySQL before every authoritative operation.
 * Ensures disabled users, role changes, branch changes, and sessionVersion bumps take effect immediately.
 */
export async function resolveMySqlLiveStaff(
  conn: mysql.Connection,
  staffId: string,
  tokenSession?: { sessionVersion?: number }
): Promise<{
  ok: boolean;
  user?: LiveMySqlStaffRecord;
  statusCode?: number;
  code?: string;
  error?: string;
}> {
  if (!staffId || typeof staffId !== 'string') {
    return {
      ok: false,
      statusCode: 401,
      code: 'UNAUTHORIZED',
      error: 'Valid staffId is required.',
    };
  }

  let rows: any[] = [];
  try {
    const [res]: any = await conn.query(
      'SELECT id, username, name, role, assignedLocationId, active, sessionVersion, customPermissions FROM `staff_users` WHERE id = ? LIMIT 1',
      [staffId]
    );
    rows = res || [];
  } catch (err: any) {
    if (err?.code === 'ER_BAD_FIELD_ERROR') {
      try {
        const [res]: any = await conn.query(
          'SELECT id, username, name, role, assignedLocationId, active, sessionVersion FROM `staff_users` WHERE id = ? LIMIT 1',
          [staffId]
        );
        rows = res || [];
      } catch (err2: any) {
        if (err2?.code === 'ER_BAD_FIELD_ERROR') {
          const [res]: any = await conn.query(
            'SELECT id, username, name, role, assignedLocationId, active FROM `staff_users` WHERE id = ? LIMIT 1',
            [staffId]
          );
          rows = res || [];
        } else {
          throw err2;
        }
      }
    } else {
      throw err;
    }
  }

  const userRow = rows?.[0];
  if (!userRow) {
    return {
      ok: false,
      statusCode: 403,
      code: 'ACCOUNT_INVALID_OR_DEACTIVATED',
      error: 'Staff account no longer exists.',
    };
  }
  if (userRow.active === 0 || userRow.active === false) {
    return {
      ok: false,
      statusCode: 403,
      code: 'ACCOUNT_INVALID_OR_DEACTIVATED',
      error: 'Staff account has been deactivated.',
    };
  }

  const dbSessionVersion = Number(userRow.sessionVersion ?? 1) || 1;
  if (tokenSession && Number(tokenSession.sessionVersion ?? 1) !== dbSessionVersion) {
    return {
      ok: false,
      statusCode: 401,
      code: 'SESSION_REVOKED',
      error: 'Session has been invalidated due to a credential, role, branch, or security update. Please sign in again.',
    };
  }

  let parsedCustomPerms: Record<string, any> = {};
  if (userRow.customPermissions && typeof userRow.customPermissions === 'object' && !Array.isArray(userRow.customPermissions)) {
    parsedCustomPerms = userRow.customPermissions;
  } else if (typeof userRow.customPermissions === 'string' && userRow.customPermissions.trim().startsWith('{')) {
    try {
      parsedCustomPerms = JSON.parse(userRow.customPermissions);
    } catch {
      parsedCustomPerms = {};
    }
  }

  return {
    ok: true,
    user: {
      id: String(userRow.id),
      username: String(userRow.username || userRow.id),
      name: String(userRow.name || userRow.username || userRow.id),
      role: String(userRow.role || 'staff'),
      assignedLocationId: normalizeAssignedBranch(String(userRow.role || 'staff'), userRow.assignedLocationId),
      active: true,
      sessionVersion: dbSessionVersion,
      isDummyAdmin: Boolean(userRow.isDummyAdmin === true || userRow.isDummyAdmin === 1 || parsedCustomPerms?.isDummyAdmin === true),
    },
  };
}

/**
 * Increments `sessionVersion` for a staff user in MySQL so previously minted
 * Bearer tokens and captured session cookies are immediately rejected everywhere.
 */
export async function revokeMySqlStaffSessions(
  conn: mysql.Connection,
  staffId: string
): Promise<{ revoked: boolean; nextSessionVersion?: number }> {
  if (!staffId || typeof staffId !== 'string') {
    return { revoked: false };
  }
  try {
    const [res]: any = await conn.query(
      'UPDATE `staff_users` SET `sessionVersion` = COALESCE(`sessionVersion`, 1) + 1 WHERE `id` = ?',
      [staffId]
    );
    const affected = Number(res?.affectedRows ?? 0);
    if (affected <= 0) {
      return { revoked: false };
    }
    const [rows]: any = await conn.query(
      'SELECT `sessionVersion` FROM `staff_users` WHERE `id` = ? LIMIT 1',
      [staffId]
    );
    return {
      revoked: true,
      nextSessionVersion: Number(rows?.[0]?.sessionVersion ?? 2) || 2,
    };
  } catch (err: any) {
    if (err?.code === 'ER_NO_SUCH_TABLE' || err?.code === 'ER_BAD_FIELD_ERROR') {
      return { revoked: false };
    }
    throw err;
  }
}

/**
 * Verifies explicit server-side bootstrap enablement and timing-safe secret match.
 */
export function verifyServerBootstrapSecret(params: {
  providedSecret?: string | null;
  env?: Record<string, string | undefined>;
}): { valid: boolean; reason?: string } {
  const env = params.env || process.env;
  if (String(env.ERP_BOOTSTRAP_ENABLED || '').toLowerCase() !== 'true') {
    return {
      valid: false,
      reason: 'BOOTSTRAP_DISABLED: Initial administrator bootstrap is disabled on this server (ERP_BOOTSTRAP_ENABLED !== true).',
    };
  }
  const configured = String(env.ERP_BOOTSTRAP_SECRET || '').trim();
  if (configured.length < 16 || isPlaceholderOrWeakSecret(configured)) {
    return {
      valid: false,
      reason: 'BOOTSTRAP_SECRET_MISSING: Server ERP_BOOTSTRAP_SECRET must be configured with a strong non-placeholder secret (>= 16 chars) for initial setup.',
    };
  }
  const candidate = String(params.providedSecret || '').trim();
  if (!candidate) {
    return {
      valid: false,
      reason: 'BOOTSTRAP_SECRET_REQUIRED: Bootstrap setup requires a valid server bootstrap secret.',
    };
  }
  const a = Buffer.from(configured, 'utf8');
  const b = Buffer.from(candidate, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return {
      valid: false,
      reason: 'BOOTSTRAP_SECRET_INVALID: Provided bootstrap secret does not match.',
    };
  }
  return { valid: true };
}

/**
 * Checks whether MySQL is strictly uninitialized AND has never completed one-time bootstrap.
 * A staff-count-zero state after initialization will NEVER re-enable bootstrap.
 */
export async function isMySqlBootstrapEligible(conn: mysql.Connection): Promise<{
  eligible: boolean;
  reason?: string;
}> {
  try {
    const [sealRows]: any = await conn.query(
      'SELECT completed FROM `erp_bootstrap_state` WHERE id = ? LIMIT 1',
      ['singleton']
    );
    if (sealRows?.[0]?.completed === 1 || sealRows?.[0]?.completed === true) {
      return {
        eligible: false,
        reason: 'BOOTSTRAP_ALREADY_COMPLETED: Initial system setup has been permanently sealed.',
      };
    }
  } catch (err: any) {
    if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_DB_ERROR') {
      return { eligible: false, reason: 'Failed to inspect bootstrap state.' };
    }
  }

  for (const tbl of ['staff_users', 'store_settings', 'sales', 'fabrics', 'audit_events']) {
    try {
      const [rows]: any = await conn.query(`SELECT COUNT(*) AS cnt FROM \`${tbl}\``);
      if (Number(rows?.[0]?.cnt || 0) > 0) {
        try {
          await sealMySqlBootstrapState(conn, 'existing_system');
        } catch {}
        return {
          eligible: false,
          reason: `BOOTSTRAP_ALREADY_INITIALIZED: Existing records detected in "${tbl}".`,
        };
      }
    } catch (err: any) {
      if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_DB_ERROR') {
        return { eligible: false, reason: `Failed to inspect "${tbl}" initialization state.` };
      }
    }
  }

  return { eligible: true };
}

export async function sealMySqlBootstrapState(
  conn: mysql.Connection,
  bootstrapAdminId: string
): Promise<void> {
  await conn.query(
    `CREATE TABLE IF NOT EXISTS erp_bootstrap_state (
      id VARCHAR(32) PRIMARY KEY,
      completed TINYINT(1) NOT NULL DEFAULT 1,
      completedAt VARCHAR(64) NOT NULL,
      bootstrapAdminId VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  );
  const [existingRows]: any = await conn.query(
    'SELECT completed FROM `erp_bootstrap_state` WHERE id = ? LIMIT 1',
    ['singleton']
  );
  if (Array.isArray(existingRows) && existingRows.length > 0 && Number(existingRows[0]?.completed) === 1) {
    return;
  }
  await conn.query(
    'INSERT INTO `erp_bootstrap_state` (id, completed, completedAt, bootstrapAdminId) VALUES (?, ?, ?, ?)',
    ['singleton', 1, new Date().toISOString(), bootstrapAdminId]
  );
}

/**
 * Verifies a staff password or PIN against a MySQL `staff_users` + `staff_credentials_private` row.
 * Plaintext password/PIN comparison is strictly disabled.
 */
export async function verifyMySqlStaffCredential(params: {
  conn: mysql.Connection;
  usernameOrId: string;
  password?: string;
  pin?: string;
}): Promise<{
  ok: boolean;
  user?: LiveMySqlStaffRecord;
  upgradedFromLegacyHash?: boolean;
  error?: string;
}> {
  const { conn, usernameOrId, password, pin } = params;
  let rows: any[] = [];
  let hasSessionVersionCol = true;
  try {
    const [res]: any = await conn.query(
      'SELECT id, username, name, role, assignedLocationId, active, sessionVersion FROM `staff_users` WHERE id = ? OR LOWER(username) = LOWER(?) LIMIT 1',
      [usernameOrId, usernameOrId]
    );
    rows = res || [];
  } catch (err: any) {
    if (err?.code === 'ER_BAD_FIELD_ERROR') {
      hasSessionVersionCol = false;
      const [res]: any = await conn.query(
        'SELECT id, username, name, role, assignedLocationId, active FROM `staff_users` WHERE id = ? OR LOWER(username) = LOWER(?) LIMIT 1',
        [usernameOrId, usernameOrId]
      );
      rows = res || [];
    } else {
      throw err;
    }
  }

  const userRow = rows?.[0];
  if (!userRow || userRow.active === 0 || userRow.active === false) {
    return { ok: false, error: 'Invalid credentials.' };
  }

  let privateRow: any = null;
  let hasPrivateTable = true;
  try {
    const [privRows]: any = await conn.query(
      'SELECT passwordHash, pinHash, credentialSalt FROM `staff_credentials_private` WHERE staffId = ? LIMIT 1',
      [userRow.id]
    );
    privateRow = privRows?.[0] || null;
  } catch (err: any) {
    if (err?.code === 'ER_NO_SUCH_TABLE') {
      hasPrivateTable = false;
    }
  }

  let legacyRow: any = null;
  if (!privateRow) {
    try {
      const [legRows]: any = await conn.query(
        'SELECT passwordHash, pinHash, credentialSalt FROM `staff_users` WHERE id = ? LIMIT 1',
        [userRow.id]
      );
      legacyRow = legRows?.[0] || null;
    } catch {}
  }

  const storedPwdHash = privateRow?.passwordHash || legacyRow?.passwordHash;
  const storedPinHash = privateRow?.pinHash || legacyRow?.pinHash;
  const salt = privateRow?.credentialSalt || legacyRow?.credentialSalt || null;

  let verified = false;
  let verifiedVia: 'password' | 'pin' | null = null;
  if (password && storedPwdHash && verifySecretAgainstStoredHash(password, storedPwdHash, salt)) {
    verified = true;
    verifiedVia = 'password';
  }
  if (!verified && pin && storedPinHash && verifySecretAgainstStoredHash(pin, storedPinHash, salt)) {
    verified = true;
    verifiedVia = 'pin';
  }

  if (!verified) {
    return { ok: false, error: 'Invalid credentials.' };
  }

  let sessionVersion = Number(userRow.sessionVersion ?? 1) || 1;
  let upgradedFromLegacyHash = false;
  const matchedLegacy =
    (verifiedVia === 'password' && isLegacySha256Hash(storedPwdHash, salt)) ||
    (verifiedVia === 'pin' && isLegacySha256Hash(storedPinHash, salt));
  const storedOnStaffUsers = Boolean(!privateRow && legacyRow && (legacyRow.passwordHash || legacyRow.pinHash));

  if ((matchedLegacy || storedOnStaffUsers) && hasPrivateTable) {
    const newSecret = verifiedVia === 'password' ? String(password) : String(pin);
    const scryptRes = hashSecretScrypt(newSecret);
    const nextPwdHash =
      verifiedVia === 'password'
        ? scryptRes.hash
        : preserveLegacyHashFormat(storedPwdHash, salt);
    const nextPinHash =
      verifiedVia === 'pin'
        ? scryptRes.hash
        : preserveLegacyHashFormat(storedPinHash, salt);
    const nowIso = new Date().toISOString();
    const nextSessionVersion = sessionVersion + 1;

    try {
      await conn.beginTransaction();
      await conn.query(
        'INSERT INTO `staff_credentials_private` (`staffId`, `username`, `passwordHash`, `pinHash`, `credentialSalt`, `updatedAt`) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE `username` = VALUES(`username`), `passwordHash` = VALUES(`passwordHash`), `pinHash` = VALUES(`pinHash`), `credentialSalt` = VALUES(`credentialSalt`), `updatedAt` = VALUES(`updatedAt`)',
        [userRow.id, userRow.username, nextPwdHash, nextPinHash, scryptRes.salt, nowIso]
      );
      if (storedOnStaffUsers) {
        try {
          await conn.query(
            'UPDATE `staff_users` SET `passwordHash` = NULL, `pinHash` = NULL, `credentialSalt` = NULL WHERE `id` = ?',
            [userRow.id]
          );
        } catch {}
      }
      if (hasSessionVersionCol) {
        await conn.query(
          'UPDATE `staff_users` SET `sessionVersion` = ? WHERE `id` = ?',
          [nextSessionVersion, userRow.id]
        );
        sessionVersion = nextSessionVersion;
      }
      await conn.commit();
      upgradedFromLegacyHash = true;
    } catch {
      try { await conn.rollback(); } catch {}
    }
  }

  return {
    ok: true,
    upgradedFromLegacyHash,
    user: {
      id: String(userRow.id),
      username: String(userRow.username),
      name: String(userRow.name || userRow.username),
      role: String(userRow.role),
      assignedLocationId: normalizeAssignedBranch(String(userRow.role), userRow.assignedLocationId),
      active: true,
      sessionVersion,
    },
  };
}

/**
 * Atomically upserts a staff user profile and scrypt-hashed credentials in MySQL.
 * Automatically bumps `sessionVersion` on password, PIN, role, branch, active-status change, or explicit reset.
 */
export async function upsertMySqlStaffWithCredentials(params: {
  conn: mysql.Connection;
  staffUser: {
    id: string;
    name: string;
    username: string;
    role: string;
    assignedLocationId?: string;
    phone?: string;
    email?: string;
    active?: boolean;
    customPermissions?: Record<string, any>;
    isDummyAdmin?: boolean;
    sessionVersion?: number;
  };
  password?: string;
  pin?: string;
  invalidateSessions?: boolean;
  sealBootstrap?: boolean;
}): Promise<{ sessionVersion: number }> {
  const { conn, staffUser, password, pin, invalidateSessions, sealBootstrap } = params;
  if (sealBootstrap) {
    await conn.query(
      `CREATE TABLE IF NOT EXISTS erp_bootstrap_state (
        id VARCHAR(32) PRIMARY KEY,
        completed TINYINT(1) NOT NULL DEFAULT 1,
        completedAt VARCHAR(64) NOT NULL,
        bootstrapAdminId VARCHAR(64) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    );
  }
  await conn.beginTransaction();
  try {
    let existingRow: any = null;
    let hasSessionVersionCol = true;
    try {
      const [exRows]: any = await conn.query(
        'SELECT id, role, assignedLocationId, active, sessionVersion FROM `staff_users` WHERE id = ? LIMIT 1',
        [staffUser.id]
      );
      existingRow = exRows?.[0] || null;
    } catch (err: any) {
      if (err?.code === 'ER_BAD_FIELD_ERROR') {
        hasSessionVersionCol = false;
        const [exRows]: any = await conn.query(
          'SELECT id, role, assignedLocationId, active FROM `staff_users` WHERE id = ? LIMIT 1',
          [staffUser.id]
        );
        existingRow = exRows?.[0] || null;
      } else {
        throw err;
      }
    }

    const prevVersion = Number(existingRow?.sessionVersion ?? 1) || 1;
    const prevActive = existingRow ? existingRow.active !== 0 && existingRow.active !== false : true;
    const nextActive = staffUser.active !== false;
    const prevLoc = normalizeAssignedBranch(existingRow?.role, existingRow?.assignedLocationId);
    const nextLoc = normalizeAssignedBranch(staffUser.role, staffUser.assignedLocationId);

    const securityChanged = Boolean(
      invalidateSessions ||
        (existingRow &&
          (Boolean(password) ||
            Boolean(pin) ||
            existingRow.role !== staffUser.role ||
            prevLoc !== nextLoc ||
            prevActive !== nextActive))
    );

    const nextSessionVersion = securityChanged
      ? prevVersion + 1
      : existingRow
      ? prevVersion
      : Number(staffUser.sessionVersion ?? 1) || 1;

    const mergedCustomPerms: Record<string, any> = {
      ...(staffUser.customPermissions && typeof staffUser.customPermissions === 'object' && !Array.isArray(staffUser.customPermissions)
        ? staffUser.customPermissions
        : {}),
    };
    if (staffUser.isDummyAdmin === true) {
      mergedCustomPerms.isDummyAdmin = true;
    } else if (staffUser.isDummyAdmin === false) {
      delete mergedCustomPerms.isDummyAdmin;
    }
    const customPermsJson = JSON.stringify(mergedCustomPerms);

    if (hasSessionVersionCol) {
      if (existingRow) {
        await conn.query(
          'UPDATE `staff_users` SET name = ?, username = ?, role = ?, assignedLocationId = ?, phone = ?, email = ?, active = ?, sessionVersion = ?, customPermissions = ? WHERE id = ?',
          [
            staffUser.name,
            staffUser.username,
            staffUser.role,
            nextLoc,
            staffUser.phone || '',
            staffUser.email || '',
            nextActive ? 1 : 0,
            nextSessionVersion,
            customPermsJson,
            staffUser.id,
          ]
        );
      } else {
        await conn.query(
          'INSERT INTO `staff_users` (id, name, username, role, assignedLocationId, phone, email, active, sessionVersion, customPermissions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            staffUser.id,
            staffUser.name,
            staffUser.username,
            staffUser.role,
            nextLoc,
            staffUser.phone || '',
            staffUser.email || '',
            nextActive ? 1 : 0,
            nextSessionVersion,
            customPermsJson,
          ]
        );
      }
    } else if (existingRow) {
      await conn.query(
        'UPDATE `staff_users` SET name = ?, username = ?, role = ?, assignedLocationId = ?, phone = ?, email = ?, active = ?, customPermissions = ? WHERE id = ?',
        [
          staffUser.name,
          staffUser.username,
          staffUser.role,
          nextLoc,
          staffUser.phone || '',
          staffUser.email || '',
          nextActive ? 1 : 0,
          customPermsJson,
          staffUser.id,
        ]
      );
    } else {
      await conn.query(
        'INSERT INTO `staff_users` (id, name, username, role, assignedLocationId, phone, email, active, customPermissions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          staffUser.id,
          staffUser.name,
          staffUser.username,
          staffUser.role,
          nextLoc,
          staffUser.phone || '',
          staffUser.email || '',
          nextActive ? 1 : 0,
          customPermsJson,
        ]
      );
    }

    if (password || pin) {
      const [existingPrivRows]: any = await conn.query(
        'SELECT passwordHash, pinHash, credentialSalt FROM `staff_credentials_private` WHERE staffId = ? LIMIT 1',
        [staffUser.id]
      );
      const existingPriv = existingPrivRows?.[0];
      const salt = existingPriv?.credentialSalt || crypto.randomBytes(16).toString('hex');
      const nextPwdHash = password ? hashSecretScrypt(password, salt).hash : existingPriv?.passwordHash || '';
      const nextPinHash = pin ? hashSecretScrypt(pin, salt).hash : existingPriv?.pinHash || '';
      if (existingPriv) {
        await conn.query(
          'UPDATE `staff_credentials_private` SET username = ?, passwordHash = ?, pinHash = ?, credentialSalt = ?, updatedAt = ? WHERE staffId = ?',
          [staffUser.username, nextPwdHash, nextPinHash, salt, new Date().toISOString(), staffUser.id]
        );
      } else {
        await conn.query(
          'INSERT INTO `staff_credentials_private` (staffId, username, passwordHash, pinHash, credentialSalt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
          [staffUser.id, staffUser.username, nextPwdHash, nextPinHash, salt, new Date().toISOString()]
        );
      }
    }

    if (sealBootstrap) {
      await sealMySqlBootstrapState(conn, staffUser.id);
    }

    await conn.commit();
    return { sessionVersion: nextSessionVersion };
  } catch (err) {
    try {
      await conn.rollback();
    } catch {}
    throw err;
  }
}

export function cookieCsrfProtection(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next();
  }
  const hasCookie = Boolean(req.headers.cookie && req.headers.cookie.includes('razt_erp_session='));
  const hasBearer = Boolean(
    req.headers.authorization && String(req.headers.authorization).startsWith('Bearer ')
  );
  if (hasCookie && !hasBearer) {
    const requestedWith = String(req.headers['x-requested-with'] || '');
    const originHeader = String(req.headers['origin'] || '').trim();
    const hostHeader = String(req.headers['x-forwarded-host'] || req.headers['host'] || '')
      .split(',')[0]
      .trim();
    if (originHeader) {
      let originHostMatches = false;
      if (hostHeader) {
        try {
          originHostMatches = new URL(originHeader).host === hostHeader;
        } catch {
          originHostMatches = false;
        }
      }
      if (!originHostMatches) {
        return res.status(403).json({
          success: false,
          code: 'CSRF_BLOCKED',
          error: 'Cross-site mutation rejected.',
        });
      }
    } else if (requestedWith !== 'XMLHttpRequest') {
      return res.status(403).json({
        success: false,
        code: 'CSRF_BLOCKED',
        error: 'Cross-site mutation rejected.',
      });
    }
  }
  return next();
}

