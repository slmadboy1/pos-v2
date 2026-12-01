import express from 'express';
import net from 'net';
import tls from 'tls';

export interface RateLimitConsumeResult {
  allowed: boolean;
  count: number;
  remaining: number;
  retryAfterSec: number;
}

export interface RateLimitStore {
  readonly mode: 'memory' | 'redis';
  consume(key: string, maxRequests: number, windowMs: number): Promise<RateLimitConsumeResult>;
  reset?(): void;
}

export interface TrustProxyPolicy {
  enabled: boolean;
  hops: number;
  trustedProxyIps: Set<string>;
}

export function parseTrustProxySetting(raw?: string): TrustProxyPolicy {
  const val = (raw ?? process.env.TRUST_PROXY ?? 'false').trim();
  if (!val || val.toLowerCase() === 'false' || val === '0') {
    return { enabled: false, hops: 0, trustedProxyIps: new Set() };
  }
  if (val.toLowerCase() === 'true') {
    return { enabled: true, hops: 1, trustedProxyIps: new Set() };
  }
  const asNum = Number(val);
  if (Number.isInteger(asNum) && asNum > 0 && asNum <= 10) {
    return { enabled: true, hops: asNum, trustedProxyIps: new Set() };
  }
  const ips = val
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (ips.length > 0) {
    return { enabled: true, hops: 1, trustedProxyIps: new Set(ips) };
  }
  return { enabled: false, hops: 0, trustedProxyIps: new Set() };
}

function normalizeRemoteIp(ip: string | undefined): string {
  if (!ip) return 'unknown';
  const trimmed = ip.trim();
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed;
}

/**
 * Resolves caller IP safely: ignores X-Forwarded-For unless TRUST_PROXY is explicitly enabled
 * (and if an explicit proxy allowlist is configured, verifies the immediate peer matches it).
 */
export function resolveTrustedClientIp(
  req: Pick<express.Request, 'headers' | 'socket'>,
  policy?: TrustProxyPolicy
): string {
  const effectivePolicy = policy || parseTrustProxySetting();
  const socketIp = normalizeRemoteIp(req.socket?.remoteAddress);

  if (!effectivePolicy.enabled) {
    return socketIp || 'unknown';
  }

  if (
    effectivePolicy.trustedProxyIps.size > 0 &&
    !effectivePolicy.trustedProxyIps.has(socketIp)
  ) {
    // Untrusted direct peer attempting to spoof X-Forwarded-For
    return socketIp || 'unknown';
  }

  const xffRaw = req.headers?.['x-forwarded-for'];
  const xffStr = Array.isArray(xffRaw) ? xffRaw.join(',') : String(xffRaw || '');
  if (!xffStr.trim()) {
    return socketIp || 'unknown';
  }

  const chain = xffStr
    .split(',')
    .map((part) => normalizeRemoteIp(part))
    .filter(Boolean);

  if (chain.length === 0) {
    return socketIp || 'unknown';
  }

  const hops = Math.max(1, effectivePolicy.hops || 1);
  const targetIdx = Math.max(0, chain.length - hops);
  return chain[targetIdx] || socketIp || 'unknown';
}

export class MemoryRateLimitStore implements RateLimitStore {
  readonly mode = 'memory' as const;
  private buckets = new Map<string, { count: number; resetAt: number }>();

  async consume(key: string, maxRequests: number, windowMs: number): Promise<RateLimitConsumeResult> {
    const now = Date.now();
    const existing = this.buckets.get(key);

    if (!existing || now > existing.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return {
        allowed: true,
        count: 1,
        remaining: Math.max(0, maxRequests - 1),
        retryAfterSec: Math.ceil(windowMs / 1000),
      };
    }

    if (existing.count >= maxRequests) {
      return {
        allowed: false,
        count: existing.count,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      count: existing.count,
      remaining: Math.max(0, maxRequests - existing.count),
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  reset(): void {
    this.buckets.clear();
  }
}

export type RedisCommandExecutor = (args: string[]) => Promise<any>;

function encodeRespCommand(args: string[]): Buffer {
  const chunks: string[] = [`*${args.length}\r\n`];
  for (const arg of args) {
    const buf = Buffer.from(String(arg), 'utf8');
    chunks.push(`$${buf.length}\r\n${arg}\r\n`);
  }
  return Buffer.from(chunks.join(''), 'utf8');
}

function parseRespValue(buf: Buffer, offset = 0): { value: any; nextOffset: number } | null {
  if (offset >= buf.length) return null;
  const lineEnd = buf.indexOf('\r\n', offset);
  if (lineEnd === -1) return null;

  const prefix = String.fromCharCode(buf[offset]);
  const header = buf.slice(offset + 1, lineEnd).toString('utf8');

  if (prefix === '+') return { value: header, nextOffset: lineEnd + 2 };
  if (prefix === ':') return { value: Number(header), nextOffset: lineEnd + 2 };
  if (prefix === '-') throw new Error(`Redis error: ${header}`);
  if (prefix === '$') {
    const len = Number(header);
    if (len === -1) return { value: null, nextOffset: lineEnd + 2 };
    const end = lineEnd + 2 + len;
    if (buf.length < end + 2) return null;
    return { value: buf.slice(lineEnd + 2, end).toString('utf8'), nextOffset: end + 2 };
  }
  if (prefix === '*') {
    const count = Number(header);
    if (count === -1) return { value: null, nextOffset: lineEnd + 2 };
    let cursor = lineEnd + 2;
    const arr: any[] = [];
    for (let i = 0; i < count; i++) {
      const item = parseRespValue(buf, cursor);
      if (!item) return null;
      arr.push(item.value);
      cursor = item.nextOffset;
    }
    return { value: arr, nextOffset: cursor };
  }
  throw new Error(`Unsupported Redis RESP prefix: ${prefix}`);
}

export function createRespRedisExecutor(redisUrl: string): RedisCommandExecutor {
  const parsed = new URL(redisUrl);
  const useTls = parsed.protocol === 'rediss:';
  const host = parsed.hostname || '127.0.0.1';
  const port = parsed.port ? Number(parsed.port) : 6379;
  const password = parsed.password ? decodeURIComponent(parsed.password) : '';
  const username = parsed.username ? decodeURIComponent(parsed.username) : '';

  const runSingleSocketCommand = (args: string[]) =>
    new Promise<any>((resolve, reject) => {
      const socket = useTls
        ? tls.connect({ host, port, rejectUnauthorized: true })
        : net.connect({ host, port });

      socket.setTimeout(3000);
      let recv = Buffer.alloc(0);
      let stepIndex = 0;
      const commands: string[][] = [];
      if (password) {
        commands.push(username ? ['AUTH', username, password] : ['AUTH', password]);
      }
      commands.push(args);

      const finish = (err?: Error, val?: any) => {
        socket.destroy();
        if (err) reject(err);
        else resolve(val);
      };

      socket.on('timeout', () => finish(new Error('Redis connection timed out')));
      socket.on('error', (err) => finish(err));
      socket.on('connect', () => {
        for (const cmd of commands) {
          socket.write(encodeRespCommand(cmd));
        }
      });
      socket.on('data', (chunk: Buffer) => {
        recv = Buffer.concat([recv, chunk]);
        try {
          let offset = 0;
          while (stepIndex < commands.length) {
            const res = parseRespValue(recv, offset);
            if (!res) break;
            offset = res.nextOffset;
            stepIndex += 1;
            if (stepIndex === commands.length) {
              return finish(undefined, res.value);
            }
          }
          recv = recv.slice(offset);
        } catch (err: any) {
          finish(err);
        }
      });
    });

  return runSingleSocketCommand;
}

const REDIS_RATE_LIMIT_LUA =
  "local c = redis.call('INCR', KEYS[1]); if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); end; local ttl = redis.call('PTTL', KEYS[1]); return {c, ttl};";

export class RedisRateLimitStore implements RateLimitStore {
  readonly mode = 'redis' as const;
  private execCommand: RedisCommandExecutor;
  private keyPrefix: string;

  constructor(params: { redisUrl?: string; execCommand?: RedisCommandExecutor; keyPrefix?: string }) {
    if (params.execCommand) {
      this.execCommand = params.execCommand;
    } else if (params.redisUrl) {
      this.execCommand = createRespRedisExecutor(params.redisUrl);
    } else {
      throw new Error('RedisRateLimitStore requires redisUrl or execCommand.');
    }
    this.keyPrefix = params.keyPrefix || 'razt:rl:';
  }

  async consume(key: string, maxRequests: number, windowMs: number): Promise<RateLimitConsumeResult> {
    const fullKey = `${this.keyPrefix}${key}`;
    const res = await this.execCommand(['EVAL', REDIS_RATE_LIMIT_LUA, '1', fullKey, String(windowMs)]);
    const count = Number(Array.isArray(res) ? res[0] : 1);
    const pttl = Number(Array.isArray(res) ? res[1] : windowMs);
    const retryAfterSec = Math.max(1, Math.ceil((pttl > 0 ? pttl : windowMs) / 1000));

    return {
      allowed: count <= maxRequests,
      count,
      remaining: Math.max(0, maxRequests - count),
      retryAfterSec,
    };
  }
}

export function createApiRateLimiter(options?: {
  maxRequests?: number;
  windowMs?: number;
  store?: RateLimitStore;
  redisUrl?: string;
  trustProxy?: string;
  requireSharedStoreInProd?: boolean;
}) {
  const maxRequests = options?.maxRequests ?? 60;
  const windowMs = options?.windowMs ?? 60 * 1000;
  const redisUrl = options?.redisUrl ?? process.env.REDIS_URL?.trim();
  const isProd = process.env.NODE_ENV === 'production';
  const requireRedisInProd =
    options?.requireSharedStoreInProd ?? process.env.RATE_LIMIT_REQUIRE_REDIS === 'true';

  const memoryFallback = new MemoryRateLimitStore();
  const store: RateLimitStore =
    options?.store ||
    (redisUrl
      ? new RedisRateLimitStore({ redisUrl })
      : memoryFallback);

  if (isProd && store.mode !== 'redis') {
    console.warn(
      '[RateLimit] Production instance is using single-instance MemoryRateLimitStore because REDIS_URL is not configured.'
    );
  }

  const trustPolicy = parseTrustProxySetting(options?.trustProxy);

  const middleware: express.RequestHandler & {
    getStoreMode?: () => 'memory' | 'redis';
    resetMemoryForTest?: () => void;
  } = async (req, res, next) => {
    if (isProd && requireRedisInProd && store.mode !== 'redis') {
      return res.status(503).json({
        success: false,
        code: 'RATE_LIMIT_SHARED_STORE_REQUIRED',
        error: 'Shared Redis rate-limit store is required in production multi-instance mode.',
      });
    }

    const clientIp = resolveTrustedClientIp(req, trustPolicy);
    try {
      const result = await store.consume(clientIp, maxRequests, windowMs);
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(result.remaining));
      res.setHeader('X-RateLimit-Store', store.mode);

      if (!result.allowed) {
        res.setHeader('Retry-After', String(result.retryAfterSec));
        return res.status(429).json({
          success: false,
          code: 'RATE_LIMIT_EXCEEDED',
          error: `Security Rate Limit Exceeded: Too many requests. Please wait ${result.retryAfterSec} seconds.`,
        });
      }
      return next();
    } catch (err: any) {
      if (isProd && requireRedisInProd) {
        return res.status(503).json({
          success: false,
          code: 'RATE_LIMIT_STORE_UNAVAILABLE',
          error: 'Rate limit store unavailable.',
        });
      }
      // Graceful fallback to memory limiter when Redis is temporarily unreachable in non-strict setups
      const fallbackResult = await memoryFallback.consume(clientIp, maxRequests, windowMs);
      if (!fallbackResult.allowed) {
        res.setHeader('Retry-After', String(fallbackResult.retryAfterSec));
        return res.status(429).json({
          success: false,
          code: 'RATE_LIMIT_EXCEEDED',
          error: `Security Rate Limit Exceeded: Too many requests. Please wait ${fallbackResult.retryAfterSec} seconds.`,
        });
      }
      void err;
      return next();
    }
  };

  middleware.getStoreMode = () => store.mode;
  middleware.resetMemoryForTest = () => memoryFallback.reset();
  return middleware;
}
