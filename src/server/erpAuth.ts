import crypto from 'crypto';
import express from 'express';
import mysql from 'mysql2/promise';
import { MySqlAuthContext, VALID_STAFF_ROLES } from '../utils/mysqlSecurityPolicy';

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
  iat: number;
  exp: number;
}

const SESSION_COOKIE_NAME = 'razt_erp_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const OVERRIDE_TTL_MS = 2 * 60 * 1000;

// Track used single-use override IDs in memory (bounded to last 5000 entries)
const consumedOverrides = new Set<string>();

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

export function verifySecretAgainstStoredHash(secret: string, storedHash?: string | null): boolean {
  if (!secret || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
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

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      out[key] = decodeURIComponent(val);
    }
  }
  return out;
}

export function setSessionCookie(res: express.Response, token: string): void {
  const cookieParts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=None',
    'Secure',
    'Partitioned',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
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
  return decoded;
}

export function toMySqlAuthContext(session: ErpSessionUser | null): MySqlAuthContext {
  if (!session) return { authenticated: false, role: 'guest' };
  return {
    authenticated: true,
    staffId: session.staffId,
    role: session.role,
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
    'journal_post',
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

export function userHasBranchAccess(session: ErpSessionUser, branchId: string): boolean {
  if (!branchId || branchId === 'all') return true;
  if (session.role === 'super_admin' || session.role === 'accountant' || session.role === 'auditor') {
    return true;
  }
  if (!session.assignedLocationId || session.assignedLocationId === 'all') {
    return true;
  }
  return session.assignedLocationId === branchId;
}

export function issueSessionTokenForUser(
  user: {
    id: string;
    username: string;
    name?: string;
    role: string;
    assignedLocationId?: string;
  },
  signingSecret: string
): string {
  const now = Date.now();
  return signErpToken(
    {
      staffId: user.id,
      username: user.username,
      name: user.name || user.username,
      role: user.role,
      assignedLocationId: user.assignedLocationId || 'all',
      iat: now,
      exp: now + SESSION_TTL_MS,
    },
    signingSecret
  );
}

export function issueOverrideToken(
  approver: { id: string; name?: string; role: string },
  action: SensitiveActionType | string,
  branchId: string,
  signingSecret: string
): string {
  const now = Date.now();
  return signErpToken(
    {
      overrideId: `ovr_${crypto.randomBytes(8).toString('hex')}`,
      approverId: approver.id,
      approverName: approver.name || approver.id,
      approverRole: approver.role,
      action,
      branchId: branchId || 'all',
      iat: now,
      exp: now + OVERRIDE_TTL_MS,
    },
    signingSecret
  );
}

export function consumeOverrideToken(
  token: string,
  expectedAction: SensitiveActionType,
  expectedBranchId: string,
  signingSecret: string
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

  consumedOverrides.add(claims.overrideId);
  if (consumedOverrides.size > 5000) {
    const first = consumedOverrides.values().next().value;
    if (first) consumedOverrides.delete(first);
  }
  return { valid: true, claims };
}

/**
 * Verifies a staff password or PIN against a MySQL `staff_users` + `staff_credentials_private` row.
 */
export async function verifyMySqlStaffCredential(params: {
  conn: mysql.Connection;
  usernameOrId: string;
  password?: string;
  pin?: string;
}): Promise<{
  ok: boolean;
  user?: { id: string; username: string; name: string; role: string; assignedLocationId: string; active: boolean };
  error?: string;
}> {
  const { conn, usernameOrId, password, pin } = params;
  const [rows]: any = await conn.query(
    'SELECT id, username, name, role, assignedLocationId, active, password, pin, passwordHash, pinHash FROM `staff_users` WHERE id = ? OR LOWER(username) = LOWER(?) LIMIT 1',
    [usernameOrId, usernameOrId]
  );
  const userRow = rows?.[0];
  if (!userRow) {
    return { ok: false, error: 'Staff user not found.' };
  }
  if (userRow.active === 0 || userRow.active === false) {
    return { ok: false, error: 'Staff account is deactivated.' };
  }

  let privateRow: any = null;
  try {
    const [privRows]: any = await conn.query(
      'SELECT passwordHash, pinHash FROM `staff_credentials_private` WHERE staffId = ? LIMIT 1',
      [userRow.id]
    );
    privateRow = privRows?.[0] || null;
  } catch {
    // Table may not exist before migration; fall back to staff_users hash columns
  }

  const storedPwdHash = privateRow?.passwordHash || userRow.passwordHash;
  const storedPinHash = privateRow?.pinHash || userRow.pinHash;

  let verified = false;
  if (password) {
    if (storedPwdHash) {
      verified = verifySecretAgainstStoredHash(password, storedPwdHash);
    } else if (typeof userRow.password === 'string' && !userRow.password.startsWith('[SECURED_')) {
      verified = userRow.password === password;
    }
  } else if (pin) {
    if (storedPinHash) {
      verified = verifySecretAgainstStoredHash(pin, storedPinHash);
    } else if (typeof userRow.pin === 'string' && !userRow.pin.startsWith('[SECURED_')) {
      verified = userRow.pin === pin;
    }
  }

  if (!verified) {
    return { ok: false, error: 'Invalid credentials.' };
  }

  return {
    ok: true,
    user: {
      id: String(userRow.id),
      username: String(userRow.username),
      name: String(userRow.name || userRow.username),
      role: String(userRow.role),
      assignedLocationId: String(userRow.assignedLocationId || 'all'),
      active: true,
    },
  };
}
