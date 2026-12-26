import http from 'http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import {
  extractErpSessionFromRequest,
  issueSessionTokenForUser,
  SESSION_IDLE_TTL_MS,
  SESSION_REMEMBER_TTL_MS,
  signErpToken,
  verifyErpToken,
  type ErpSessionUser,
} from '../server/erpAuth';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';

const SECRET = 'session_remember_me_idle_test_secret_32b!';
const activeServers: http.Server[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

async function createAuthHarness() {
  const cluster = new AcidFirestoreCluster();
  await upsertFirestoreStaffWithCredentials({
    db: cluster.db,
    staffUser: {
      id: 'usr_mgr',
      username: 'mgr',
      name: 'Branch Manager',
      role: 'store_manager',
      assignedLocationId: 'loc_main',
      active: true,
      sessionVersion: 1,
    },
    password: 'ManagerPassword1!',
    pin: '482913',
  });

  const app = express();
  app.use(express.json());
  registerErpServerRoutes({
    app,
    signingSecret: SECRET,
    apiRateLimiter: (_req: any, _res: any, next: any) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'firestore' }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (e: any) => String(e?.message || e),
    firestoreAdmin: { db: cluster.db, auth: cluster.adminAuth },
  });

  const server = http.createServer(app);
  activeServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  return { baseUrl: `http://127.0.0.1:${addr.port}`, cluster };
}

describe('Session Remember Me (30 days) & 5-hour idle expiration', () => {
  it('defaults to 5-hour TTL and Max-Age=18000 when rememberMe is unchecked/omitted', async () => {
    const { baseUrl } = await createAuthHarness();
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'mgr', password: 'ManagerPassword1!' }),
    });
    const body = await res.json();
    const setCookie = res.headers.get('set-cookie') || '';

    expect(res.status).toBe(200);
    expect(body.rememberMe).toBe(false);
    expect(body.idleTimeoutMs).toBe(SESSION_IDLE_TTL_MS);
    expect(setCookie).toContain(`Max-Age=${Math.floor(SESSION_IDLE_TTL_MS / 1000)}`);
    expect(setCookie).toContain('HttpOnly');

    const claims = verifyErpToken<ErpSessionUser>(body.token, SECRET)!;
    expect(claims.rememberMe).toBe(false);
    expect(claims.exp - claims.iat).toBe(SESSION_IDLE_TTL_MS);
  });

  it('issues 30-day TTL and Max-Age=2592000 when rememberMe is checked', async () => {
    const { baseUrl } = await createAuthHarness();
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'mgr', password: 'ManagerPassword1!', rememberMe: true }),
    });
    const body = await res.json();
    const setCookie = res.headers.get('set-cookie') || '';

    expect(res.status).toBe(200);
    expect(body.rememberMe).toBe(true);
    expect(body.idleTimeoutMs).toBeNull();
    expect(setCookie).toContain(`Max-Age=${Math.floor(SESSION_REMEMBER_TTL_MS / 1000)}`);

    const claims = verifyErpToken<ErpSessionUser>(body.token, SECRET)!;
    expect(claims.rememberMe).toBe(true);
    expect(claims.exp - claims.iat).toBe(SESSION_REMEMBER_TTL_MS);
  });

  it('rejects non-remembered sessions after 5 hours of inactivity, while allowing remembered sessions past 5 hours', () => {
    const sixHoursAgo = Date.now() - 6 * 60 * 60 * 1000;
    const idleToken = signErpToken(
      {
        staffId: 'usr_mgr',
        username: 'mgr',
        role: 'store_manager',
        assignedLocationId: 'loc_main',
        sessionVersion: 1,
        rememberMe: false,
        lastActivityAt: sixHoursAgo,
        iat: sixHoursAgo,
        exp: Date.now() + 60 * 60 * 1000, // exp artificially future to prove idle check triggers
      },
      SECRET
    );
    const rememberedToken = signErpToken(
      {
        staffId: 'usr_mgr',
        username: 'mgr',
        role: 'store_manager',
        assignedLocationId: 'loc_main',
        sessionVersion: 1,
        rememberMe: true,
        lastActivityAt: sixHoursAgo,
        iat: sixHoursAgo,
        exp: sixHoursAgo + SESSION_REMEMBER_TTL_MS,
      },
      SECRET
    );

    expect(
      extractErpSessionFromRequest({ headers: { authorization: `Bearer ${idleToken}` } } as any, SECRET)
    ).toBeNull();
    expect(
      extractErpSessionFromRequest({ headers: { authorization: `Bearer ${rememberedToken}` } } as any, SECRET)
    ).not.toBeNull();
  });

  it('slides 5h token on /api/auth/session/refresh, preserves 30d exp, and rejects revoked sessionVersion', async () => {
    const { baseUrl, cluster } = await createAuthHarness();
    const shortToken = issueSessionTokenForUser(
      { id: 'usr_mgr', username: 'mgr', role: 'store_manager', assignedLocationId: 'loc_main', sessionVersion: 1 },
      SECRET,
      { rememberMe: false, expOverride: Date.now() + 10 * 60 * 1000 }
    );
    const refreshShort = await fetch(`${baseUrl}/api/auth/session/refresh`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${shortToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const refreshShortBody = await refreshShort.json();
    expect(refreshShort.status).toBe(200);
    expect(refreshShortBody.token).toBeTruthy();
    expect(refreshShortBody.expiresAt - Date.now()).toBeGreaterThan(SESSION_IDLE_TTL_MS - 10_000);

    const remExp = Date.now() + 20 * 24 * 60 * 60 * 1000;
    const remToken = issueSessionTokenForUser(
      { id: 'usr_mgr', username: 'mgr', role: 'store_manager', assignedLocationId: 'loc_main', sessionVersion: 1 },
      SECRET,
      { rememberMe: true, expOverride: remExp }
    );
    const refreshRem = await fetch(`${baseUrl}/api/auth/session/refresh`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${remToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const refreshRemBody = await refreshRem.json();
    expect(refreshRem.status).toBe(200);
    expect(refreshRemBody.token).toBeUndefined();
    expect(refreshRemBody.expiresAt).toBe(Math.floor(remExp));

    // Bump sessionVersion to revoke
    cluster.seedDoc('staffUsers', 'usr_mgr', {
      id: 'usr_mgr',
      username: 'mgr',
      name: 'Branch Manager',
      role: 'store_manager',
      assignedLocationId: 'loc_main',
      active: true,
      sessionVersion: 2,
    });
    const revoked = await fetch(`${baseUrl}/api/auth/session/refresh`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${remToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(revoked.status).toBe(401);
  });
});
