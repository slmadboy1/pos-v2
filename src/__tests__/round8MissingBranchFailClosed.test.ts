import fs from 'fs';
import http from 'http';
import path from 'path';
import express from 'express';
import { describe, expect, it } from 'vitest';
import {
  issueOverrideToken,
  issueSessionTokenForUser,
  normalizeAssignedBranch,
  resolveMySqlLiveStaff,
  upsertMySqlStaffWithCredentials,
  userHasBranchAccess,
  verifyErpToken,
  verifyMySqlStaffCredential,
  verifyOverrideTokenClaims,
} from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import {
  upsertFirestoreStaffWithCredentials,
  verifyFirestoreStaffCredential,
} from '../server/firestoreAuth';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import { authorizeMySqlOperation } from '../utils/mysqlSecurityPolicy';

const SIGNING_SECRET = 'round8_missing_branch_fail_closed_secret_min_32_bytes!';
const BRANCH_A = 'loc_kattankudy';
const BRANCH_B = 'loc_kinniya';

function createInMemoryFirestoreMock() {
  const store = new Map<string, Map<string, Record<string, any>>>();
  const getCol = (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name)!;
  };
  const makeSnap = (id: string, data?: Record<string, any>) => ({
    exists: data !== undefined,
    id,
    data: () => (data ? JSON.parse(JSON.stringify(data)) : undefined),
  });
  const db: any = {
    collection(name: string) {
      const col = getCol(name);
      return {
        doc(id: string) {
          return {
            id,
            path: `${name}/${id}`,
            async get() {
              return makeSnap(id, col.get(id));
            },
          };
        },
        limit(n: number) {
          return {
            async get() {
              const docs = Array.from(col.entries())
                .slice(0, n)
                .map(([id, data]) => makeSnap(id, data));
              return { empty: docs.length === 0, docs };
            },
          };
        },
        where(field: string, op: string, val: any) {
          const run = () => {
            const matches = Array.from(col.entries()).filter(([, data]) => {
              if (op === '==') return data[field] === val;
              return false;
            });
            return matches.map(([id, data]) => makeSnap(id, data));
          };
          return {
            limit(n: number) {
              return {
                async get() {
                  const docs = run().slice(0, n);
                  return { empty: docs.length === 0, docs };
                },
              };
            },
            async get() {
              const docs = run();
              return { empty: docs.length === 0, docs };
            },
          };
        },
        async get() {
          const docs = Array.from(col.entries()).map(([id, data]) => makeSnap(id, data));
          return { empty: docs.length === 0, docs };
        },
      };
    },
    async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      const tx = {
        async get(ref: any) {
          return ref.get();
        },
        set(ref: any, data: Record<string, any>, options?: { merge?: boolean }) {
          const [colName, docId] = String(ref.path).split('/');
          const col = getCol(colName);
          if (options?.merge && col.has(docId)) {
            col.set(docId, { ...col.get(docId), ...JSON.parse(JSON.stringify(data)) });
          } else {
            col.set(docId, JSON.parse(JSON.stringify(data)));
          }
        },
        update(ref: any, data: Record<string, any>) {
          const [colName, docId] = String(ref.path).split('/');
          const col = getCol(colName);
          col.set(docId, { ...(col.get(docId) || {}), ...JSON.parse(JSON.stringify(data)) });
        },
        delete(ref: any) {
          const [colName, docId] = String(ref.path).split('/');
          getCol(colName).delete(docId);
        },
      };
      return fn(tx);
    },
  };
  return { db, store };
}

async function startErpQueryServer(sql: AcidSqlCluster) {
  const app = express();
  app.use(express.json());
  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'mysql' }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'MySQL Error',
    createConnection: () => sql.createConnection() as any,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const post = async (urlPath: string, body: any, token?: string) => {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };

  return {
    post,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('Round 8: Accountant / Auditor / Branch Staff Missing-Branch Fail-Closed', () => {
  it('1. accountant + missing/null/undefined/empty assignedLocationId + cross-branch mutation => 403', () => {
    const missingVariants: Array<any> = [undefined, null, '', '   '];
    for (const missing of missingVariants) {
      const decision = authorizeMySqlOperation({
        table: 'customers',
        operation: 'UPDATE',
        data: { id: 'c_b', name: 'Edited Name', locationId: BRANCH_B },
        existingData: { id: 'c_b', name: 'Orig Name', locationId: BRANCH_B },
        auth: {
          authenticated: true,
          role: 'accountant',
          staffId: 'usr_acc_missing',
          assignedLocationId: missing,
        },
      });
      expect(decision.allowed).toBe(false);
      expect(decision.statusCode).toBe(403);
      expect(decision.code).toBe('BRANCH_SCOPE_DENIED');

      expect(
        userHasBranchAccess(
          {
            staffId: 'usr_acc_missing',
            username: 'acc_missing',
            name: 'Acc Missing',
            role: 'accountant',
            assignedLocationId: missing as any,
            iat: 0,
            exp: 9999999999,
          },
          BRANCH_B
        )
      ).toBe(false);
    }

    // issueOverrideToken must NOT treat accountant with missing branch as global approver
    const token = issueOverrideToken(
      { id: 'usr_acc_missing', role: 'accountant', assignedLocationId: '' },
      'discount_override',
      'all',
      SIGNING_SECRET
    );
    const verified = verifyOverrideTokenClaims(token, 'discount_override', BRANCH_B, SIGNING_SECRET);
    expect(verified.valid).toBe(false);
  });

  it('2. auditor + missing assignedLocationId + cross-branch read => 403 (ERP query & helper)', async () => {
    const cluster = new AcidSqlCluster();
    cluster.seedTable('staff_users', [
      {
        id: 'usr_aud_missing',
        username: 'aud_missing',
        name: 'Auditor Missing Branch',
        role: 'auditor',
        assignedLocationId: '',
        active: 1,
        sessionVersion: 1,
      },
    ]);
    cluster.seedTable('sales', [
      { id: 's_a', locationId: BRANCH_A, netTotal: 1000, date: '2026-06-01' },
      { id: 's_b', locationId: BRANCH_B, netTotal: 2500, date: '2026-06-01' },
    ]);
    const srv = await startErpQueryServer(cluster);
    try {
      const token = issueSessionTokenForUser(
        {
          id: 'usr_aud_missing',
          username: 'aud_missing',
          name: 'Auditor Missing Branch',
          role: 'auditor',
          assignedLocationId: undefined,
          sessionVersion: 1,
        },
        SIGNING_SECRET
      );
      const claims = verifyErpToken<any>(token, SIGNING_SECRET);
      expect(claims.assignedLocationId).toBe('');

      // Explicit cross-branch read
      const resB = await srv.post('/api/erp/query/sales', { branchId: BRANCH_B }, token);
      expect(resB.status).toBe(403);
      expect(resB.json.code).toBe('BRANCH_SCOPE_DENIED');

      // Omitted branchId read must also fail-closed
      const resAll = await srv.post('/api/erp/query/sales', {}, token);
      expect(resAll.status).toBe(403);
      expect(resAll.json.code).toBe('BRANCH_SCOPE_DENIED');

      // Also blocked for staff query
      const resStaff = await srv.post('/api/erp/query/staff', { branchId: BRANCH_A }, token);
      expect(resStaff.status).toBe(403);
      expect(resStaff.json.code).toBe('BRANCH_SCOPE_DENIED');

      expect(
        userHasBranchAccess(
          {
            staffId: 'usr_aud_missing',
            username: 'aud_missing',
            name: 'Auditor Missing Branch',
            role: 'auditor',
            assignedLocationId: '',
            iat: 0,
            exp: 9999999999,
          },
          BRANCH_B
        )
      ).toBe(false);
    } finally {
      await srv.close();
    }
  });

  it('3. accountant + assignedLocationId "all" => allowed where policy permits', async () => {
    const mutateDecision = authorizeMySqlOperation({
      table: 'customers',
      operation: 'UPDATE',
      data: { id: 'c_b', name: 'Verified Customer', locationId: BRANCH_B },
      existingData: { id: 'c_b', name: 'Old Customer', locationId: BRANCH_B },
      auth: {
        authenticated: true,
        role: 'accountant',
        staffId: 'usr_acc_global',
        assignedLocationId: 'all',
      },
    });
    expect(mutateDecision.allowed).toBe(true);

    expect(
      userHasBranchAccess(
        {
          staffId: 'usr_acc_global',
          username: 'acc_global',
          name: 'Global Accountant',
          role: 'accountant',
          assignedLocationId: 'all',
          iat: 0,
          exp: 9999999999,
        },
        BRANCH_B
      )
    ).toBe(true);

    const cluster = new AcidSqlCluster();
    cluster.seedTable('staff_users', [
      {
        id: 'usr_acc_global',
        username: 'acc_global',
        name: 'Global Accountant',
        role: 'accountant',
        assignedLocationId: 'all',
        active: 1,
        sessionVersion: 1,
      },
    ]);
    cluster.seedTable('sales', [
      { id: 's_a', locationId: BRANCH_A, netTotal: 1000, date: '2026-06-01' },
      { id: 's_b', locationId: BRANCH_B, netTotal: 2500, date: '2026-06-01' },
    ]);
    const srv = await startErpQueryServer(cluster);
    try {
      const token = issueSessionTokenForUser(
        {
          id: 'usr_acc_global',
          username: 'acc_global',
          name: 'Global Accountant',
          role: 'accountant',
          assignedLocationId: 'all',
          sessionVersion: 1,
        },
        SIGNING_SECRET
      );
      const resAll = await srv.post('/api/erp/query/sales', {}, token);
      expect(resAll.status).toBe(200);
      expect(resAll.json.rows).toHaveLength(2);

      const resB = await srv.post('/api/erp/query/sales', { branchId: BRANCH_B }, token);
      expect(resB.status).toBe(200);
      expect(resB.json.rows).toHaveLength(1);
      expect(resB.json.rows[0].id).toBe('s_b');
    } finally {
      await srv.close();
    }
  });

  it('4. auditor + assignedLocationId "all" => allowed for cross-branch reads (still read-only)', async () => {
    const cluster = new AcidSqlCluster();
    cluster.seedTable('staff_users', [
      {
        id: 'usr_aud_global',
        username: 'aud_global',
        name: 'Global Auditor',
        role: 'auditor',
        assignedLocationId: 'all',
        active: 1,
        sessionVersion: 1,
      },
    ]);
    cluster.seedTable('sales', [
      { id: 's_a', locationId: BRANCH_A, netTotal: 1000, date: '2026-06-01' },
      { id: 's_b', locationId: BRANCH_B, netTotal: 2500, date: '2026-06-01' },
    ]);
    const srv = await startErpQueryServer(cluster);
    try {
      const token = issueSessionTokenForUser(
        {
          id: 'usr_aud_global',
          username: 'aud_global',
          name: 'Global Auditor',
          role: 'auditor',
          assignedLocationId: 'all',
          sessionVersion: 1,
        },
        SIGNING_SECRET
      );
      const resAll = await srv.post('/api/erp/query/sales', {}, token);
      expect(resAll.status).toBe(200);
      expect(resAll.json.rows).toHaveLength(2);

      // Auditor remains blocked from mutating suppliers even with assignedLocationId='all'
      const mut = authorizeMySqlOperation({
        table: 'suppliers',
        operation: 'UPDATE',
        data: { id: 'sup_b', name: 'Blocked Edit', locationId: BRANCH_B },
        existingData: { id: 'sup_b', name: 'Orig', locationId: BRANCH_B },
        auth: {
          authenticated: true,
          role: 'auditor',
          staffId: 'usr_aud_global',
          assignedLocationId: 'all',
        },
      });
      expect(mut.allowed).toBe(false);
      expect(mut.statusCode).toBe(403);
    } finally {
      await srv.close();
    }
  });

  it('5. super_admin + any branch (including missing assignedLocationId) => allowed', async () => {
    expect(normalizeAssignedBranch('super_admin', undefined)).toBe('all');
    expect(normalizeAssignedBranch('super_admin', '')).toBe('all');

    const decision = authorizeMySqlOperation({
      table: 'customers',
      operation: 'UPDATE',
      data: { id: 'c_b', name: 'Admin Edit', locationId: BRANCH_B },
      existingData: { id: 'c_b', name: 'Orig', locationId: BRANCH_B },
      auth: {
        authenticated: true,
        role: 'super_admin',
        staffId: 'usr_super',
        assignedLocationId: '',
      },
    });
    expect(decision.allowed).toBe(true);

    expect(
      userHasBranchAccess(
        {
          staffId: 'usr_super',
          username: 'admin',
          name: 'Super Admin',
          role: 'super_admin',
          assignedLocationId: '',
          iat: 0,
          exp: 9999999999,
        },
        BRANCH_B
      )
    ).toBe(true);

    const cluster = new AcidSqlCluster();
    cluster.seedTable('staff_users', [
      {
        id: 'usr_super',
        username: 'admin',
        name: 'Super Admin',
        role: 'super_admin',
        assignedLocationId: '',
        active: 1,
        sessionVersion: 1,
      },
    ]);
    cluster.seedTable('sales', [
      { id: 's_a', locationId: BRANCH_A, netTotal: 1000, date: '2026-06-01' },
      { id: 's_b', locationId: BRANCH_B, netTotal: 2500, date: '2026-06-01' },
    ]);
    const srv = await startErpQueryServer(cluster);
    try {
      const token = issueSessionTokenForUser(
        {
          id: 'usr_super',
          username: 'admin',
          name: 'Super Admin',
          role: 'super_admin',
          assignedLocationId: '',
          sessionVersion: 1,
        },
        SIGNING_SECRET
      );
      const resAll = await srv.post('/api/erp/query/sales', {}, token);
      expect(resAll.status).toBe(200);
      expect(resAll.json.rows).toHaveLength(2);
    } finally {
      await srv.close();
    }
  });

  it('6. normal branch user + missing assignedLocationId => 403', async () => {
    for (const role of ['branch_admin', 'store_manager', 'cashier', 'staff', 'inventory_manager']) {
      expect(normalizeAssignedBranch(role, undefined)).toBe('');
      expect(normalizeAssignedBranch(role, null)).toBe('');
      expect(normalizeAssignedBranch(role, '')).toBe('');

      const decision = authorizeMySqlOperation({
        table: 'customers',
        operation: 'UPDATE',
        data: { id: 'c_a', name: 'Bad Edit', locationId: BRANCH_A },
        existingData: { id: 'c_a', name: 'Orig', locationId: BRANCH_A },
        auth: {
          authenticated: true,
          role,
          staffId: `usr_${role}`,
          assignedLocationId: undefined,
        },
      });
      expect(decision.allowed, `${role} missing branch`).toBe(false);
      expect(decision.statusCode).toBe(403);
      expect(decision.code).toBe('BRANCH_SCOPE_DENIED');

      expect(
        userHasBranchAccess(
          {
            staffId: `usr_${role}`,
            username: role,
            name: role,
            role,
            assignedLocationId: '',
            iat: 0,
            exp: 9999999999,
          },
          BRANCH_A
        )
      ).toBe(false);
    }

    const cluster = new AcidSqlCluster();
    cluster.seedTable('staff_users', [
      {
        id: 'usr_mgr_nobran',
        username: 'mgr_nobran',
        name: 'Unassigned Manager',
        role: 'store_manager',
        assignedLocationId: '',
        active: 1,
        sessionVersion: 1,
      },
    ]);
    cluster.seedTable('sales', [{ id: 's_a', locationId: BRANCH_A, netTotal: 1000, date: '2026-06-01' }]);
    const srv = await startErpQueryServer(cluster);
    try {
      const token = issueSessionTokenForUser(
        {
          id: 'usr_mgr_nobran',
          username: 'mgr_nobran',
          name: 'Unassigned Manager',
          role: 'store_manager',
          assignedLocationId: '',
          sessionVersion: 1,
        },
        SIGNING_SECRET
      );
      const res = await srv.post('/api/erp/query/sales', { branchId: BRANCH_A }, token);
      expect(res.status).toBe(403);
      expect(res.json.code).toBe('BRANCH_SCOPE_DENIED');
    } finally {
      await srv.close();
    }
  });

  it('7. removing/clearing assignedLocationId cannot elevate accountant/auditor to global (MySQL + Firestore + server guards + firestore.rules)', async () => {
    // 7a. MySQL: upsert staff clearing assignedLocationId normalizes to '' and bumps sessionVersion
    const cluster = new AcidSqlCluster();
    const conn = await cluster.createConnection();

    const created = await upsertMySqlStaffWithCredentials({
      conn,
      staffUser: {
        id: 'usr_acc_1',
        name: 'Branch Accountant',
        username: 'acc_branch',
        role: 'accountant',
        assignedLocationId: BRANCH_A,
        active: true,
      },
      password: 'Password#1234',
    });
    expect(created.sessionVersion).toBe(1);

    const cleared = await upsertMySqlStaffWithCredentials({
      conn,
      staffUser: {
        id: 'usr_acc_1',
        name: 'Branch Accountant',
        username: 'acc_branch',
        role: 'accountant',
        assignedLocationId: '',
        active: true,
      },
    });
    expect(cleared.sessionVersion).toBe(2);

    const live = await resolveMySqlLiveStaff(conn, 'usr_acc_1');
    expect(live.ok).toBe(true);
    expect(live.user?.assignedLocationId).toBe('');
    expect(live.user?.sessionVersion).toBe(2);

    const credCheck = await verifyMySqlStaffCredential({
      conn,
      usernameOrId: 'acc_branch',
      password: 'Password#1234',
    });
    expect(credCheck.ok).toBe(true);
    expect(credCheck.user?.assignedLocationId).toBe('');

    // Verify /api/erp/query/staff also does NOT project missing branch as 'all' for accountant/auditor
    const superToken = issueSessionTokenForUser(
      {
        id: 'usr_super_1',
        username: 'super',
        name: 'Super',
        role: 'super_admin',
        assignedLocationId: 'all',
        sessionVersion: 1,
      },
      SIGNING_SECRET
    );
    cluster.seedTable('staff_users', [
      ...cluster.getRows('staff_users'),
      {
        id: 'usr_super_1',
        username: 'super',
        name: 'Super',
        role: 'super_admin',
        assignedLocationId: 'all',
        active: 1,
        sessionVersion: 1,
      },
    ]);
    const srv = await startErpQueryServer(cluster);
    try {
      const resStaff = await srv.post('/api/erp/query/staff', {}, superToken);
      expect(resStaff.status).toBe(200);
      const projectedAcc = resStaff.json.rows.find((r: any) => r.id === 'usr_acc_1');
      expect(projectedAcc).toBeDefined();
      expect(projectedAcc.assignedLocationId).toBe('');
    } finally {
      await srv.close();
    }

    // 7b. Firestore auth: clearing assignedLocationId normalizes to '' and bumps sessionVersion
    const { db, store } = createInMemoryFirestoreMock();
    const fsCreated = await upsertFirestoreStaffWithCredentials({
      db,
      staffUser: {
        id: 'usr_aud_fs',
        name: 'Branch Auditor',
        username: 'aud_fs',
        role: 'auditor',
        assignedLocationId: BRANCH_A,
        active: true,
      },
      password: 'Password#1234',
    });
    expect(fsCreated.sessionVersion).toBe(1);

    const fsCleared = await upsertFirestoreStaffWithCredentials({
      db,
      staffUser: {
        id: 'usr_aud_fs',
        name: 'Branch Auditor',
        username: 'aud_fs',
        role: 'auditor',
        assignedLocationId: '',
        active: true,
      },
    });
    expect(fsCleared.sessionVersion).toBe(2);
    expect(store.get('staffUsers')?.get('usr_aud_fs')?.assignedLocationId).toBe('');

    const fsCred = await verifyFirestoreStaffCredential({
      db,
      usernameOrId: 'aud_fs',
      password: 'Password#1234',
    });
    expect(fsCred.ok).toBe(true);
    expect(fsCred.user?.assignedLocationId).toBe('');

    // 7c. Static invariants for server.ts RFQ supplier-reference check, fetch-table filter & firestore.rules
    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
    expect(serverSrc).toContain(
      "((resolvedAuth.role === 'accountant' || resolvedAuth.role === 'auditor') &&"
    );
    expect(serverSrc).toContain("!callerBranch || (supRow.locationId && String(supRow.locationId) !== callerBranch)");
    expect(serverSrc).toContain("const branchScopedFetchTables = new Set(['fabrics', 'fabric_remnants', 'warehouse_locations']);");

    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rulesSrc).toContain(
      "(isSuperAdmin() || (getTerminalBranch() is string && getTerminalBranch().size() > 0))"
    );
    expect(rulesSrc).toContain(
      "(getTerminalRole() in ['accountant', 'auditor'] && getTerminalBranch() == 'all')"
    );
    expect(rulesSrc).not.toContain("(getTerminalBranch() == 'all' && isManager())");
  });

  it('8. accountant/auditor with null assignedLocationId + cross-branch READ (fetch-table policy) => 403', () => {
    for (const role of ['accountant', 'auditor'] as const) {
      const readFab = authorizeMySqlOperation({
        table: 'fabrics',
        operation: 'READ',
        auth: {
          authenticated: true,
          role,
          staffId: `usr_${role}_null`,
          assignedLocationId: null as any,
        },
      });
      expect(readFab.allowed).toBe(false);
      expect(readFab.statusCode).toBe(403);
      expect(readFab.code).toBe('BRANCH_SCOPE_DENIED');

      // With explicit assignedLocationId: 'all', READ of fabrics is permitted
      const readGlobal = authorizeMySqlOperation({
        table: 'fabrics',
        operation: 'READ',
        auth: {
          authenticated: true,
          role,
          staffId: `usr_${role}_all`,
          assignedLocationId: 'all',
        },
      });
      expect(readGlobal.allowed).toBe(true);
    }
  });

  it('9. auditor + undefined assignedLocationId + cross-branch mutation => 403', () => {
    const mut = authorizeMySqlOperation({
      table: 'customers',
      operation: 'UPDATE',
      data: { id: 'c_b', name: 'Edited', locationId: BRANCH_B },
      existingData: { id: 'c_b', name: 'Orig', locationId: BRANCH_B },
      auth: {
        authenticated: true,
        role: 'auditor',
        staffId: 'usr_aud_undef',
        assignedLocationId: undefined,
      },
    });
    expect(mut.allowed).toBe(false);
    expect(mut.statusCode).toBe(403);
    expect(mut.code).toBe('BRANCH_SCOPE_DENIED');
  });

  it('10. changing assignedLocationId from null to "all" requires authorized super_admin staff-management workflow (never generic mutate or non-admin)', () => {
    for (const role of ['accountant', 'auditor', 'branch_admin', 'store_manager', 'cashier'] as const) {
      const res = authorizeMySqlOperation({
        table: 'staff_users',
        operation: 'UPDATE',
        data: { id: 'usr_target', username: 'target', role: 'accountant', assignedLocationId: 'all' },
        existingData: { id: 'usr_target', username: 'target', role: 'accountant', assignedLocationId: null },
        auth: {
          authenticated: true,
          role,
          staffId: `usr_${role}`,
          assignedLocationId: role === 'accountant' || role === 'auditor' ? 'all' : BRANCH_A,
        },
      });
      expect(res.allowed, `${role} cannot elevate assignedLocationId to 'all'`).toBe(false);
      expect(res.statusCode).toBe(403);
      expect(res.code).toBe('RBAC_FORBIDDEN');
    }

    // Firestore rules block all direct client writes to staffUsers
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rulesSrc).toMatch(/match \/staffUsers\/\{userId\}\s*\{[\s\S]*?allow create, update, delete: if false;/);

    // Non-super_admin roles with assignedLocationId='all' must NOT gain global cross-branch access
    expect(
      userHasBranchAccess(
        {
          staffId: 'usr_mgr_all',
          username: 'mgr_all',
          name: 'Manager All',
          role: 'store_manager',
          assignedLocationId: 'all',
          iat: 0,
          exp: 9999999999,
        },
        BRANCH_B
      )
    ).toBe(false);

    const mgrAllMut = authorizeMySqlOperation({
      table: 'customers',
      operation: 'UPDATE',
      data: { id: 'c_b', name: 'Bad', locationId: BRANCH_B },
      existingData: { id: 'c_b', name: 'Orig', locationId: BRANCH_B },
      auth: {
        authenticated: true,
        role: 'store_manager',
        staffId: 'usr_mgr_all',
        assignedLocationId: 'all',
      },
    });
    expect(mgrAllMut.allowed).toBe(false);
    expect(mgrAllMut.statusCode).toBe(403);
    expect(mgrAllMut.code).toBe('BRANCH_SCOPE_DENIED');

    // Authorized super_admin staff management IS allowed
    const adminElevate = authorizeMySqlOperation({
      table: 'staff_users',
      operation: 'UPDATE',
      data: { id: 'usr_target', username: 'target', role: 'accountant', assignedLocationId: 'all' },
      existingData: { id: 'usr_target', username: 'target', role: 'accountant', assignedLocationId: null },
      auth: {
        authenticated: true,
        role: 'super_admin',
        staffId: 'usr_super',
        assignedLocationId: 'all',
      },
    });
    expect(adminElevate.allowed).toBe(true);
  });
});
