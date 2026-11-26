import { StaffUser, UserRole } from '../types';
import { AuditEvent } from '../types/erp';

export interface CreateAuditEventInput {
  actorId: string;
  actorName: string;
  actorRole: UserRole | string;
  branchId: string;
  action: string;
  targetEntity: string;
  targetId: string;
  previousValue?: unknown;
  newValue?: unknown;
  reason?: string;
  approvedById?: string;
  approvedByName?: string;
  referenceTxId?: string;
}

/**
 * Creates a strictly immutable, append-only ERP audit event.
 */
export function buildImmutableAuditEvent(input: CreateAuditEventInput): AuditEvent {
  return {
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
    actorId: input.actorId || 'system',
    actorName: input.actorName || 'System',
    actorRole: String(input.actorRole || 'staff'),
    branchId: input.branchId || 'all',
    action: input.action,
    targetEntity: input.targetEntity,
    targetId: input.targetId,
    previousValue: input.previousValue,
    newValue: input.newValue,
    reason: input.reason,
    approvedById: input.approvedById,
    approvedByName: input.approvedByName,
    referenceTxId: input.referenceTxId,
    immutable: true,
  };
}

/**
 * Strips sensitive secret material (plaintext passwords/PINs and hashes) before client-side state hydration or export.
 */
export function redactStaffCredentials<T extends Partial<StaffUser>>(user: T): T {
  const copy: any = { ...user };
  if ('password' in copy && copy.password && !String(copy.password).startsWith('[SECURED_')) {
    copy.password = '[SECURED_CREDENTIAL]';
  }
  if ('pin' in copy && copy.pin && !String(copy.pin).startsWith('[SECURED_')) {
    copy.pin = '[SECURED_PIN]';
  }
  return copy as T;
}

/**
 * Computes a deterministic salted SHA-256 digest in WebCrypto (works in browser & Node 20+).
 * Used for local/offline credential checks when no network server is reachable;
 * authoritative verification in online mode happens on the Express backend using scrypt.
 */
export async function hashSecretClientSafe(secret: string, salt: string): Promise<string> {
  const payload = new TextEncoder().encode(`${salt}:${secret}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', payload);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `sha256$${salt}$${hex}`;
  }
  // Fallback non-cryptographic normalized marker only when SubtleCrypto is unavailable in insecure test contexts
  let h = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload[i];
    h = Math.imul(h, 16777619);
  }
  return `fnv$${salt}$${(h >>> 0).toString(16)}`;
}

export async function verifySecretAgainstHash(secret: string, storedHash?: string): Promise<boolean> {
  if (!secret || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [scheme, salt] = parts;
  if (scheme === 'sha256' || scheme === 'fnv') {
    const candidate = await hashSecretClientSafe(secret, salt);
    return candidate === storedHash;
  }
  return false;
}
