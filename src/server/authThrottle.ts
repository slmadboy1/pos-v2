import crypto from 'crypto';
import { createRespRedisExecutor, RedisCommandExecutor } from './rateLimiter';

export type AuthAttemptScope = 'login' | 'override';

export interface AuthThrottleCheckResult {
  allowed: boolean;
  reason?: 'ACCOUNT_LOCKED' | 'ACCOUNT_IP_LOCKED' | 'IP_LOCKED' | 'DEVICE_LOCKED' | 'BACKOFF_ACTIVE';
  retryAfterSec: number;
  failedAttempts: number;
  lockedUntilMs?: number;
  highRiskAction?: boolean;
}

interface FailureBucket {
  count: number;
  firstFailedAt: number;
  lastFailedAt: number;
  nextAllowedAt: number;
  lockedUntil: number;
}

export class AuthThrottleStoreUnavailableError extends Error {
  public readonly code: 'AUTH_THROTTLE_SHARED_STORE_REQUIRED' | 'AUTH_THROTTLE_STORE_UNAVAILABLE';
  public readonly statusCode = 503;

  constructor(
    code: 'AUTH_THROTTLE_SHARED_STORE_REQUIRED' | 'AUTH_THROTTLE_STORE_UNAVAILABLE',
    message: string
  ) {
    super(message);
    this.name = 'AuthThrottleStoreUnavailableError';
    this.code = code;
  }
}

export interface AuthThrottleStore {
  readonly mode: 'memory' | 'redis';
  getBucket(key: string): Promise<FailureBucket | null>;
  bumpBucket(params: {
    key: string;
    maxThreshold: number;
    now: number;
    windowMs: number;
    lockoutMs: number;
  }): Promise<FailureBucket>;
  deleteKeys(keys: string[]): Promise<void>;
  reset?(): Promise<void> | void;
}

export const HIGH_RISK_OVERRIDE_ACTIONS = new Set<string>([
  'sale_void',
  'period_close',
  'journal_post',
  'user_management',
  'credit_limit_change',
  'supplier_payment',
  'refund_return',
]);

export const SECURITY_SENSITIVE_PIN_ROLES = new Set<string>([
  'super_admin',
  'branch_admin',
  'store_manager',
  'accountant',
]);

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 60 * 1000;
const BASE_LOCKOUT_MS = 15 * 60 * 1000;
const HIGH_RISK_LOCKOUT_MS = 30 * 60 * 1000;
const MAX_BUCKETS = 20000;

function normalizeKeyPart(val: string | undefined | null): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._:@\-+]/g, '_')
    .slice(0, 128);
}

function hashFingerprint(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex').slice(0, 16);
}

const COMMON_ADMIN_PASSWORDS = new Set([
  'password',
  'password123',
  'password123456',
  'password12345678',
  '1234567890123456',
  '1234567890abcdef',
  'qwerty1234567890',
  'qwertyuiopasdfgh',
  'admin12345678901',
  'superadmin123456',
  'administrator123',
  'letmein123456789',
  'welcome123456789',
  'changeme12345678',
  'iloveyou12345678',
  'abc1234567890123',
  'passw0rd12345678',
  'raztpassword1234',
]);

export function validateStrongAdminPassword(password: string): {
  valid: boolean;
  error?: string;
} {
  const pw = String(password || '');
  if (pw.length < 16) {
    return {
      valid: false,
      error: 'Password must be at least 16 characters long.',
    };
  }
  const lower = pw.trim().toLowerCase();
  if (
    !lower ||
    COMMON_ADMIN_PASSWORDS.has(lower) ||
    lower.includes('placeholder') ||
    lower.includes('changeme') ||
    lower.includes('change-me') ||
    lower === 'password'
  ) {
    return {
      valid: false,
      error: 'Password is too common or predictable. Choose a unique passphrase.',
    };
  }
  if (new Set(pw.split('')).size < 6) {
    return {
      valid: false,
      error: 'Password must contain a stronger mix of characters (at least 6 unique characters).',
    };
  }
  return { valid: true };
}

function isSequentialDigits(pin: string): boolean {
  if (pin.length < 4) return false;
  let allAsc = true;
  let allDesc = true;
  for (let i = 1; i < pin.length; i += 1) {
    const prev = Number(pin[i - 1]);
    const curr = Number(pin[i]);
    if (curr !== prev + 1) allAsc = false;
    if (curr !== prev - 1) allDesc = false;
  }
  if (allAsc || allDesc) return true;
  // Also reject wrap-around or embedded obvious runs like 123456 / 654321 / 012345 / 987654
  const asc = '01234567890';
  const desc = '09876543210';
  if (pin.length >= 6 && (asc.includes(pin) || desc.includes(pin))) return true;
  return false;
}

export function isStrongSecurityPin(pin: string, role?: string): boolean {
  const clean = String(pin || '').trim();
  if (!/^\d+$/.test(clean)) return false;
  const minLen = role && SECURITY_SENSITIVE_PIN_ROLES.has(role) ? 6 : 4;
  if (clean.length < minLen) return false;
  if (/^(\d)\1+$/.test(clean)) return false;
  if (isSequentialDigits(clean)) return false;
  if (clean === '123456' || clean === '654321' || clean === '012345' || clean === '1234') return false;
  return true;
}

function computeNextBucket(
  existing: FailureBucket | null,
  params: { maxThreshold: number; now: number; windowMs: number; lockoutMs: number }
): FailureBucket {
  const { maxThreshold, now, windowMs, lockoutMs } = params;
  const active =
    existing && (now < existing.lockedUntil || now - existing.firstFailedAt <= windowMs)
      ? existing
      : null;
  const count = active ? active.count + 1 : 1;
  const firstFailedAt = active ? active.firstFailedAt : now;
  const backoffMs =
    count >= 2
      ? Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, count - 2))
      : 0;
  const lockedUntil =
    count >= maxThreshold
      ? Math.max(active?.lockedUntil || 0, now + lockoutMs)
      : active?.lockedUntil || 0;
  return {
    count,
    firstFailedAt,
    lastFailedAt: now,
    nextAllowedAt: now + backoffMs,
    lockedUntil,
  };
}

function isBucketActive(b: FailureBucket | null, now: number, windowMs: number): boolean {
  if (!b) return false;
  return now < b.lockedUntil || now - b.firstFailedAt <= windowMs;
}

function evaluateBuckets(params: {
  acctBucket: FailureBucket | null;
  acctIpBucket: FailureBucket | null;
  ipBucket: FailureBucket | null;
  devBucket: FailureBucket | null;
  now: number;
  highRisk: boolean;
}): AuthThrottleCheckResult {
  const { acctBucket, acctIpBucket, ipBucket, devBucket, now, highRisk } = params;
  if (acctBucket && now < acctBucket.lockedUntil) {
    return {
      allowed: false,
      reason: 'ACCOUNT_LOCKED',
      retryAfterSec: Math.max(1, Math.ceil((acctBucket.lockedUntil - now) / 1000)),
      failedAttempts: acctBucket.count,
      lockedUntilMs: acctBucket.lockedUntil,
      highRiskAction: highRisk,
    };
  }
  if (acctIpBucket && now < acctIpBucket.lockedUntil) {
    return {
      allowed: false,
      reason: 'ACCOUNT_IP_LOCKED',
      retryAfterSec: Math.max(1, Math.ceil((acctIpBucket.lockedUntil - now) / 1000)),
      failedAttempts: acctIpBucket.count,
      lockedUntilMs: acctIpBucket.lockedUntil,
      highRiskAction: highRisk,
    };
  }
  if (ipBucket && now < ipBucket.lockedUntil) {
    return {
      allowed: false,
      reason: 'IP_LOCKED',
      retryAfterSec: Math.max(1, Math.ceil((ipBucket.lockedUntil - now) / 1000)),
      failedAttempts: ipBucket.count,
      lockedUntilMs: ipBucket.lockedUntil,
      highRiskAction: highRisk,
    };
  }
  if (devBucket && now < devBucket.lockedUntil) {
    return {
      allowed: false,
      reason: 'DEVICE_LOCKED',
      retryAfterSec: Math.max(1, Math.ceil((devBucket.lockedUntil - now) / 1000)),
      failedAttempts: devBucket.count,
      lockedUntilMs: devBucket.lockedUntil,
      highRiskAction: highRisk,
    };
  }

  const candidates = [acctIpBucket, acctBucket, devBucket, ipBucket].filter(Boolean) as FailureBucket[];
  let maxNextAllowed = 0;
  let maxCount = 0;
  for (const c of candidates) {
    if (c.nextAllowedAt > maxNextAllowed) maxNextAllowed = c.nextAllowedAt;
    if (c.count > maxCount) maxCount = c.count;
  }
  if (maxNextAllowed > now) {
    return {
      allowed: false,
      reason: 'BACKOFF_ACTIVE',
      retryAfterSec: Math.max(1, Math.ceil((maxNextAllowed - now) / 1000)),
      failedAttempts: maxCount,
      highRiskAction: highRisk,
    };
  }

  return {
    allowed: true,
    retryAfterSec: 0,
    failedAttempts: maxCount,
    highRiskAction: highRisk,
  };
}

export class MemoryAuthThrottleStore implements AuthThrottleStore {
  readonly mode = 'memory' as const;
  private readonly buckets = new Map<string, FailureBucket>();

  private pruneExpired(now: number, windowMs: number) {
    if (this.buckets.size < MAX_BUCKETS) return;
    for (const [k, b] of this.buckets.entries()) {
      if (now - b.lastFailedAt > windowMs && now >= b.lockedUntil) {
        this.buckets.delete(k);
      }
    }
    if (this.buckets.size >= MAX_BUCKETS) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey) this.buckets.delete(oldestKey);
    }
  }

  getBucketSync(key: string): FailureBucket | null {
    return this.buckets.get(key) || null;
  }

  bumpBucketSync(params: {
    key: string;
    maxThreshold: number;
    now: number;
    windowMs: number;
    lockoutMs: number;
  }): FailureBucket {
    this.pruneExpired(params.now, params.windowMs);
    const next = computeNextBucket(this.buckets.get(params.key) || null, params);
    this.buckets.set(params.key, next);
    return next;
  }

  deleteKeysSync(keys: string[]): void {
    for (const k of keys) this.buckets.delete(k);
  }

  resetSync(): void {
    this.buckets.clear();
  }

  async getBucket(key: string): Promise<FailureBucket | null> {
    return this.getBucketSync(key);
  }

  async bumpBucket(params: {
    key: string;
    maxThreshold: number;
    now: number;
    windowMs: number;
    lockoutMs: number;
  }): Promise<FailureBucket> {
    return this.bumpBucketSync(params);
  }

  async deleteKeys(keys: string[]): Promise<void> {
    this.deleteKeysSync(keys);
  }

  reset(): void {
    this.resetSync();
  }
}

const REDIS_AUTH_THROTTLE_BUMP_LUA = [
  "local raw = redis.call('GET', KEYS[1]);",
  "local now = tonumber(ARGV[1]);",
  "local windowMs = tonumber(ARGV[2]);",
  "local maxThreshold = tonumber(ARGV[3]);",
  "local lockoutMs = tonumber(ARGV[4]);",
  "local baseBackoff = tonumber(ARGV[5]);",
  "local maxBackoff = tonumber(ARGV[6]);",
  "local count = 0;",
  "local firstFailedAt = now;",
  "local lockedUntil = 0;",
  "if raw then",
  "  local ok, obj = pcall(cjson.decode, raw);",
  "  if ok and obj then",
  "    local prevLocked = tonumber(obj.lockedUntil) or 0;",
  "    local prevFirst = tonumber(obj.firstFailedAt) or now;",
  "    if (now < prevLocked) or ((now - prevFirst) <= windowMs) then",
  "      count = tonumber(obj.count) or 0;",
  "      firstFailedAt = prevFirst;",
  "      lockedUntil = prevLocked;",
  "    end",
  "  end",
  "end",
  "count = count + 1;",
  "local backoff = 0;",
  "if count >= 2 then",
  "  backoff = math.min(maxBackoff, baseBackoff * math.pow(2, count - 2));",
  "end",
  "if count >= maxThreshold then",
  "  local cand = now + lockoutMs;",
  "  if cand > lockedUntil then lockedUntil = cand; end",
  "end",
  "local nextAllowedAt = now + backoff;",
  "local payload = cjson.encode({ count = count, firstFailedAt = firstFailedAt, lastFailedAt = now, nextAllowedAt = nextAllowedAt, lockedUntil = lockedUntil });",
  "local ttl = math.max(windowMs, lockedUntil - now) + 60000;",
  "redis.call('SET', KEYS[1], payload, 'PX', math.ceil(ttl));",
  "return payload;",
].join(' ');

export class RedisAuthThrottleStore implements AuthThrottleStore {
  readonly mode = 'redis' as const;
  private readonly execCommand: RedisCommandExecutor;
  private readonly keyPrefix: string;

  constructor(params: { redisUrl?: string; execCommand?: RedisCommandExecutor; keyPrefix?: string }) {
    if (params.execCommand) {
      this.execCommand = params.execCommand;
    } else if (params.redisUrl) {
      this.execCommand = createRespRedisExecutor(params.redisUrl);
    } else {
      throw new Error('RedisAuthThrottleStore requires redisUrl or execCommand.');
    }
    this.keyPrefix = params.keyPrefix || 'razt:auth_throttle:';
  }

  private fullKey(key: string): string {
    return `${this.keyPrefix}${key}`;
  }

  async getBucket(key: string): Promise<FailureBucket | null> {
    const raw = await this.execCommand(['GET', this.fullKey(key)]);
    if (!raw || typeof raw !== 'string') return null;
    try {
      const parsed = JSON.parse(raw);
      return {
        count: Number(parsed.count || 0),
        firstFailedAt: Number(parsed.firstFailedAt || 0),
        lastFailedAt: Number(parsed.lastFailedAt || 0),
        nextAllowedAt: Number(parsed.nextAllowedAt || 0),
        lockedUntil: Number(parsed.lockedUntil || 0),
      };
    } catch {
      return null;
    }
  }

  async bumpBucket(params: {
    key: string;
    maxThreshold: number;
    now: number;
    windowMs: number;
    lockoutMs: number;
  }): Promise<FailureBucket> {
    const raw = await this.execCommand([
      'EVAL',
      REDIS_AUTH_THROTTLE_BUMP_LUA,
      '1',
      this.fullKey(params.key),
      String(params.now),
      String(params.windowMs),
      String(params.maxThreshold),
      String(params.lockoutMs),
      String(BASE_BACKOFF_MS),
      String(MAX_BACKOFF_MS),
    ]);
    if (typeof raw !== 'string') {
      throw new Error('Unexpected Redis response from auth throttle Lua script.');
    }
    const parsed = JSON.parse(raw);
    return {
      count: Number(parsed.count || 0),
      firstFailedAt: Number(parsed.firstFailedAt || 0),
      lastFailedAt: Number(parsed.lastFailedAt || 0),
      nextAllowedAt: Number(parsed.nextAllowedAt || 0),
      lockedUntil: Number(parsed.lockedUntil || 0),
    };
  }

  async deleteKeys(keys: string[]): Promise<void> {
    const fullKeys = keys.filter(Boolean).map((k) => this.fullKey(k));
    if (fullKeys.length === 0) return;
    await this.execCommand(['DEL', ...fullKeys]);
  }
}

export class AuthThrottleGuard {
  private readonly memoryStore: MemoryAuthThrottleStore;
  private readonly store: AuthThrottleStore;
  private readonly nowFn: () => number;
  private readonly requireSharedStoreInProd?: boolean;
  private readonly isProdOverride?: boolean;

  constructor(options?: {
    nowFn?: () => number;
    store?: AuthThrottleStore;
    redisUrl?: string;
    requireSharedStoreInProd?: boolean;
    isProd?: boolean;
  }) {
    this.nowFn = options?.nowFn || (() => Date.now());
    this.memoryStore = new MemoryAuthThrottleStore();
    this.requireSharedStoreInProd = options?.requireSharedStoreInProd;
    this.isProdOverride = options?.isProd;

    const redisUrl = options?.redisUrl ?? process.env.REDIS_URL?.trim();
    if (options?.store) {
      this.store = options.store;
    } else if (redisUrl) {
      this.store = new RedisAuthThrottleStore({ redisUrl });
    } else {
      this.store = this.memoryStore;
    }
  }

  getStoreMode(): 'memory' | 'redis' {
    return this.store.mode;
  }

  private mustRequireRedis(): boolean {
    const isProd = this.isProdOverride ?? process.env.NODE_ENV === 'production';
    const requireRedis =
      this.requireSharedStoreInProd ?? process.env.RATE_LIMIT_REQUIRE_REDIS === 'true';
    return isProd && requireRedis;
  }

  private assertSharedStoreAvailable(): void {
    if (this.mustRequireRedis() && this.store.mode !== 'redis') {
      throw new AuthThrottleStoreUnavailableError(
        'AUTH_THROTTLE_SHARED_STORE_REQUIRED',
        'Shared Redis authentication throttle store is required in production multi-instance mode.'
      );
    }
  }

  private getThresholds(scope: AuthAttemptScope, action?: string) {
    const highRisk = scope === 'override' && Boolean(action && HIGH_RISK_OVERRIDE_ACTIONS.has(action));
    if (scope === 'override') {
      return {
        highRisk,
        accountIpMax: highRisk ? 3 : 4,
        accountMax: highRisk ? 5 : 7,
        ipMax: highRisk ? 10 : 15,
        deviceMax: highRisk ? 5 : 8,
        lockoutMs: highRisk ? HIGH_RISK_LOCKOUT_MS : BASE_LOCKOUT_MS,
        windowMs: DEFAULT_WINDOW_MS,
      };
    }
    return {
      highRisk: false,
      accountIpMax: 5,
      accountMax: 10,
      ipMax: 25,
      deviceMax: 12,
      lockoutMs: BASE_LOCKOUT_MS,
      windowMs: DEFAULT_WINDOW_MS,
    };
  }

  private buildKeys(params: {
    scope: AuthAttemptScope;
    account: string;
    ip: string;
    deviceFingerprint?: string;
  }) {
    const acct = normalizeKeyPart(params.account) || 'unknown_acct';
    const ip = normalizeKeyPart(params.ip) || 'unknown_ip';
    const prefix = params.scope;
    const deviceKey = params.deviceFingerprint
      ? `${prefix}:dev:${hashFingerprint(params.deviceFingerprint)}`
      : null;
    return {
      accountKey: `${prefix}:acct:${acct}`,
      ipKey: `${prefix}:ip:${ip}`,
      accountIpKey: `${prefix}:acctip:${acct}::${ip}`,
      deviceKey,
    };
  }

  // Synchronous API (for in-process unit tests / memory mode)
  check(params: {
    scope: AuthAttemptScope;
    account: string;
    ip: string;
    deviceFingerprint?: string;
    action?: string;
  }): AuthThrottleCheckResult {
    this.assertSharedStoreAvailable();
    const now = this.nowFn();
    const t = this.getThresholds(params.scope, params.action);
    const keys = this.buildKeys(params);

    const read = (k: string) => {
      const b = this.memoryStore.getBucketSync(k);
      if (!isBucketActive(b, now, t.windowMs)) {
        if (b) this.memoryStore.deleteKeysSync([k]);
        return null;
      }
      return b;
    };

    return evaluateBuckets({
      acctBucket: read(keys.accountKey),
      acctIpBucket: read(keys.accountIpKey),
      ipBucket: read(keys.ipKey),
      devBucket: keys.deviceKey ? read(keys.deviceKey) : null,
      now,
      highRisk: t.highRisk,
    });
  }

  recordFailure(params: {
    scope: AuthAttemptScope;
    account: string;
    ip: string;
    deviceFingerprint?: string;
    action?: string;
  }): AuthThrottleCheckResult {
    this.assertSharedStoreAvailable();
    const now = this.nowFn();
    const t = this.getThresholds(params.scope, params.action);
    const keys = this.buildKeys(params);

    const acctIp = this.memoryStore.bumpBucketSync({
      key: keys.accountIpKey, maxThreshold: t.accountIpMax, now, windowMs: t.windowMs, lockoutMs: t.lockoutMs,
    });
    const acct = this.memoryStore.bumpBucketSync({
      key: keys.accountKey, maxThreshold: t.accountMax, now, windowMs: t.windowMs, lockoutMs: t.lockoutMs,
    });
    const ip = this.memoryStore.bumpBucketSync({
      key: keys.ipKey, maxThreshold: t.ipMax, now, windowMs: t.windowMs, lockoutMs: t.lockoutMs,
    });
    const dev = keys.deviceKey
      ? this.memoryStore.bumpBucketSync({
          key: keys.deviceKey, maxThreshold: t.deviceMax, now, windowMs: t.windowMs, lockoutMs: t.lockoutMs,
        })
      : null;

    return this.summarizeFailure(acct, acctIp, ip, dev, now, t.highRisk);
  }

  recordSuccess(params: {
    scope: AuthAttemptScope;
    account: string;
    ip: string;
    deviceFingerprint?: string;
  }): void {
    const keys = this.buildKeys(params);
    const toDel = [keys.accountIpKey, keys.accountKey];
    if (keys.deviceKey) toDel.push(keys.deviceKey);
    this.memoryStore.deleteKeysSync(toDel);
  }

  // Asynchronous distributed API (uses Redis when configured, fails closed if RATE_LIMIT_REQUIRE_REDIS=true in production)
  async checkAsync(params: {
    scope: AuthAttemptScope;
    account: string;
    ip: string;
    deviceFingerprint?: string;
    action?: string;
  }): Promise<AuthThrottleCheckResult> {
    this.assertSharedStoreAvailable();
    if (this.store.mode !== 'redis') {
      return this.check(params);
    }

    const now = this.nowFn();
    const t = this.getThresholds(params.scope, params.action);
    const keys = this.buildKeys(params);

    try {
      const [acctRaw, acctIpRaw, ipRaw, devRaw] = await Promise.all([
        this.store.getBucket(keys.accountKey),
        this.store.getBucket(keys.accountIpKey),
        this.store.getBucket(keys.ipKey),
        keys.deviceKey ? this.store.getBucket(keys.deviceKey) : Promise.resolve(null),
      ]);
      const filter = (b: FailureBucket | null) => (isBucketActive(b, now, t.windowMs) ? b : null);
      return evaluateBuckets({
        acctBucket: filter(acctRaw),
        acctIpBucket: filter(acctIpRaw),
        ipBucket: filter(ipRaw),
        devBucket: filter(devRaw),
        now,
        highRisk: t.highRisk,
      });
    } catch (err: any) {
      if (this.mustRequireRedis()) {
        throw new AuthThrottleStoreUnavailableError(
          'AUTH_THROTTLE_STORE_UNAVAILABLE',
          'Shared Redis authentication throttle store is unavailable.'
        );
      }
      void err;
      return this.check(params);
    }
  }

  async recordFailureAsync(params: {
    scope: AuthAttemptScope;
    account: string;
    ip: string;
    deviceFingerprint?: string;
    action?: string;
  }): Promise<AuthThrottleCheckResult> {
    this.assertSharedStoreAvailable();
    if (this.store.mode !== 'redis') {
      return this.recordFailure(params);
    }

    const now = this.nowFn();
    const t = this.getThresholds(params.scope, params.action);
    const keys = this.buildKeys(params);

    try {
      const [acctIp, acct, ip, dev] = await Promise.all([
        this.store.bumpBucket({ key: keys.accountIpKey, maxThreshold: t.accountIpMax, now, windowMs: t.windowMs, lockoutMs: t.lockoutMs }),
        this.store.bumpBucket({ key: keys.accountKey, maxThreshold: t.accountMax, now, windowMs: t.windowMs, lockoutMs: t.lockoutMs }),
        this.store.bumpBucket({ key: keys.ipKey, maxThreshold: t.ipMax, now, windowMs: t.windowMs, lockoutMs: t.lockoutMs }),
        keys.deviceKey
          ? this.store.bumpBucket({ key: keys.deviceKey, maxThreshold: t.deviceMax, now, windowMs: t.windowMs, lockoutMs: t.lockoutMs })
          : Promise.resolve(null),
      ]);
      return this.summarizeFailure(acct, acctIp, ip, dev, now, t.highRisk);
    } catch (err: any) {
      if (this.mustRequireRedis()) {
        throw new AuthThrottleStoreUnavailableError(
          'AUTH_THROTTLE_STORE_UNAVAILABLE',
          'Shared Redis authentication throttle store is unavailable.'
        );
      }
      void err;
      return this.recordFailure(params);
    }
  }

  async recordSuccessAsync(params: {
    scope: AuthAttemptScope;
    account: string;
    ip: string;
    deviceFingerprint?: string;
  }): Promise<void> {
    if (this.store.mode !== 'redis') {
      this.recordSuccess(params);
      return;
    }
    const keys = this.buildKeys(params);
    const toDel = [keys.accountIpKey, keys.accountKey];
    if (keys.deviceKey) toDel.push(keys.deviceKey);
    try {
      await this.store.deleteKeys(toDel);
    } catch {
      if (!this.mustRequireRedis()) {
        this.recordSuccess(params);
      }
    }
  }

  private summarizeFailure(
    acct: FailureBucket,
    acctIp: FailureBucket,
    ip: FailureBucket,
    dev: FailureBucket | null,
    now: number,
    highRisk: boolean
  ): AuthThrottleCheckResult {
    if (now < acct.lockedUntil) {
      return {
        allowed: false,
        reason: 'ACCOUNT_LOCKED',
        retryAfterSec: Math.max(1, Math.ceil((acct.lockedUntil - now) / 1000)),
        failedAttempts: acct.count,
        lockedUntilMs: acct.lockedUntil,
        highRiskAction: highRisk,
      };
    }
    if (now < acctIp.lockedUntil) {
      return {
        allowed: false,
        reason: 'ACCOUNT_IP_LOCKED',
        retryAfterSec: Math.max(1, Math.ceil((acctIp.lockedUntil - now) / 1000)),
        failedAttempts: acctIp.count,
        lockedUntilMs: acctIp.lockedUntil,
        highRiskAction: highRisk,
      };
    }
    if (dev && now < dev.lockedUntil) {
      return {
        allowed: false,
        reason: 'DEVICE_LOCKED',
        retryAfterSec: Math.max(1, Math.ceil((dev.lockedUntil - now) / 1000)),
        failedAttempts: dev.count,
        lockedUntilMs: dev.lockedUntil,
        highRiskAction: highRisk,
      };
    }
    if (now < ip.lockedUntil) {
      return {
        allowed: false,
        reason: 'IP_LOCKED',
        retryAfterSec: Math.max(1, Math.ceil((ip.lockedUntil - now) / 1000)),
        failedAttempts: ip.count,
        lockedUntilMs: ip.lockedUntil,
        highRiskAction: highRisk,
      };
    }

    const backoffUntil = Math.max(acctIp.nextAllowedAt, acct.nextAllowedAt, dev?.nextAllowedAt || 0);
    return {
      allowed: true,
      retryAfterSec: backoffUntil > now ? Math.max(1, Math.ceil((backoffUntil - now) / 1000)) : 0,
      failedAttempts: acctIp.count,
      highRiskAction: highRisk,
    };
  }

  reset(): void {
    this.memoryStore.resetSync();
  }
}

export function createAuthThrottleGuard(options?: {
  nowFn?: () => number;
  store?: AuthThrottleStore;
  redisUrl?: string;
  requireSharedStoreInProd?: boolean;
  isProd?: boolean;
}): AuthThrottleGuard {
  const guard = new AuthThrottleGuard(options);
  const isProd = options?.isProd ?? process.env.NODE_ENV === 'production';
  if (isProd && guard.getStoreMode() !== 'redis') {
    console.warn(
      '[AuthThrottle] Production instance is using single-instance MemoryAuthThrottleStore because REDIS_URL is not configured. Set REDIS_URL and RATE_LIMIT_REQUIRE_REDIS=true for multi-instance deployments.'
    );
  }
  return guard;
}

export const defaultAuthThrottleGuard = createAuthThrottleGuard();
