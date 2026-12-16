import mysql from 'mysql2/promise';

export interface FaultRule {
  id: string;
  table?: string;
  op?: 'SELECT' | 'INSERT' | 'REPLACE' | 'UPDATE' | 'DELETE';
  afterCount?: number;
  errorCode?: string;
  errorMessage?: string;
  once?: boolean;
  delayMs?: number;
  hits: number;
}

const TABLE_PRIMARY_KEYS: Record<string, string> = {
  staff_users: 'id',
  staff_credentials_private: 'staffId',
  store_settings: 'id',
  fiscal_periods: 'id',
  chart_of_accounts: 'id',
  fabrics: 'id',
  customers: 'id',
  customer_credit_accounts: 'customerId',
  customer_credit_txs: 'id',
  suppliers: 'id',
  inward_purchase_orders: 'id',
  goods_received_notes: 'id',
  supplier_invoices: 'id',
  payment_allocations: 'id',
  supplier_transactions: 'id',
  stock_balances: 'id',
  stock_movements: 'id',
  inventory_cost_snapshots: 'id',
  stock_transfer_notes: 'id',
  tailoring_orders: 'id',
  sales: 'id',
  returns: 'id',
  return_vouchers: 'id',
  cheques: 'id',
  cash_transactions: 'id',
  pos_shifts: 'id',
  bank_accounts: 'id',
  inter_branch_settlements: 'id',
  journal_entries: 'id',
  journal_lines: 'id',
  audit_events: 'id',
  sync_idempotency_keys: 'idempotencyKey',
  erp_bootstrap_state: 'id',
};

const UNIQUE_KEY_INDEXES: Record<string, string[]> = {
  sync_idempotency_keys: ['idempotencyKey'],
  journal_entries: ['id', 'idempotencyKey'],
  stock_movements: ['id', 'idempotencyKey'],
  sales: ['id', 'idempotencyKey'],
  cheques: ['id', 'chequeNumber'],
};

function cloneValue<T>(val: T): T {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  return JSON.parse(JSON.stringify(val));
}

function makeSqlError(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

function splitTopLevelCommas(str: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        parts.push(str.slice(start, i).trim());
        start = i + 1;
      }
    }
  }
  parts.push(str.slice(start).trim());
  return parts.filter(Boolean);
}

function cleanIdent(raw: string): string {
  return raw.trim().replace(/^`|`$/g, '');
}

export class AcidSqlCluster {
  public tables = new Map<string, Map<string, Record<string, any>>>();
  public droppedTables = new Set<string>();
  public faultRules: FaultRule[] = [];
  public txStats = {
    begins: 0,
    commits: 0,
    rollbacks: 0,
    queries: 0,
  };

  private connSeq = 0;
  private locks = new Map<
    string,
    { holderId: number; waiters: Array<{ connId: number; resolve: () => void }> }
  >();

  constructor(initialTables?: Record<string, Record<string, any>[]>) {
    for (const table of Object.keys(TABLE_PRIMARY_KEYS)) {
      this.tables.set(table, new Map());
    }
    if (initialTables) {
      for (const [table, rows] of Object.entries(initialTables)) {
        this.seedTable(table, rows);
      }
    }
  }

  public seedTable(table: string, rows: Record<string, any>[]): void {
    const map = this.tables.get(table) || new Map<string, Record<string, any>>();
    const pkCol = TABLE_PRIMARY_KEYS[table] || 'id';
    for (const r of rows) {
      const cloned = cloneValue(r);
      const pk = String(cloned[pkCol] ?? cloned.id ?? `${map.size + 1}`);
      map.set(pk, cloned);
    }
    this.tables.set(table, map);
  }

  public getRows(table: string): Record<string, any>[] {
    const map = this.tables.get(table);
    return map ? Array.from(map.values()).map((r) => cloneValue(r)) : [];
  }

  public dropTable(table: string): void {
    this.droppedTables.add(table);
  }

  public restoreTable(table: string): void {
    this.droppedTables.delete(table);
  }

  public addFault(rule: Omit<FaultRule, 'hits'>): void {
    this.faultRules.push({ ...rule, hits: 0 });
  }

  public clearFaults(): void {
    this.faultRules = [];
  }

  private async acquireLock(connId: number, lockKey: string): Promise<void> {
    const existing = this.locks.get(lockKey);
    if (!existing) {
      this.locks.set(lockKey, { holderId: connId, waiters: [] });
      return;
    }
    if (existing.holderId === connId) {
      return;
    }
    await new Promise<void>((resolve) => {
      existing.waiters.push({ connId, resolve });
    });
  }

  private releaseLockEntry(connId: number, lockKey: string): void {
    const entry = this.locks.get(lockKey);
    if (!entry || entry.holderId !== connId) return;
    if (entry.waiters.length > 0) {
      const next = entry.waiters.shift()!;
      entry.holderId = next.connId;
      next.resolve();
    } else {
      this.locks.delete(lockKey);
    }
  }

  private releaseAllLocks(connId: number): void {
    for (const key of Array.from(this.locks.keys())) {
      this.releaseLockEntry(connId, key);
    }
  }

  public createConnection = async (): Promise<mysql.Connection> => {
    this.connSeq += 1;
    const connId = this.connSeq;
    let inTx = false;
    let txOverlay: Map<string, Map<string, Record<string, any>>> | null = null;
    let txDirtyPks = new Map<string, Set<string>>();
    const txHeldKeys = new Set<string>();

    const markDirty = (table: string, pk: string) => {
      let set = txDirtyPks.get(table);
      if (!set) {
        set = new Set();
        txDirtyPks.set(table, set);
      }
      set.add(pk);
    };

    const acquireRowLock = async (table: string, key: string) => {
      const lockKey = `${table}:${key}`;
      if (!inTx) {
        await this.acquireLock(connId, lockKey);
        return () => this.releaseSingleNonTxLock(connId, lockKey);
      }
      if (!txHeldKeys.has(lockKey)) {
        await this.acquireLock(connId, lockKey);
        txHeldKeys.add(lockKey);
      }
      return () => {};
    };

    const getTableMap = (table: string, refreshUntouched = false): Map<string, Record<string, any>> => {
      if (this.droppedTables.has(table)) {
        throw makeSqlError('ER_NO_SUCH_TABLE', `Table '${table}' doesn't exist`);
      }
      if (inTx && txOverlay) {
        let m = txOverlay.get(table);
        const committedBase = this.tables.get(table) || new Map();
        if (!m) {
          m = new Map();
          for (const [k, v] of committedBase.entries()) {
            m.set(k, cloneValue(v));
          }
          txOverlay.set(table, m);
        } else if (refreshUntouched) {
          const dirty = txDirtyPks.get(table);
          for (const [k, v] of committedBase.entries()) {
            if (!dirty || !dirty.has(k)) {
              m.set(k, cloneValue(v));
            }
          }
        }
        return m;
      }
      let m = this.tables.get(table);
      if (!m) {
        m = new Map();
        this.tables.set(table, m);
      }
      return m;
    };

    const commitTx = () => {
      if (inTx && txOverlay) {
        for (const [table, dirtySet] of txDirtyPks.entries()) {
          const localRows = txOverlay.get(table);
          if (!localRows) continue;
          let target = this.tables.get(table);
          if (!target) {
            target = new Map();
            this.tables.set(table, target);
          }
          for (const pk of dirtySet) {
            if (localRows.has(pk)) {
              target.set(pk, cloneValue(localRows.get(pk)!));
            }
          }
        }
        this.txStats.commits += 1;
      }
      txOverlay = null;
      txDirtyPks = new Map();
      inTx = false;
      txHeldKeys.clear();
      this.releaseAllLocks(connId);
    };

    const rollbackTx = () => {
      if (inTx) {
        this.txStats.rollbacks += 1;
      }
      txOverlay = null;
      txDirtyPks = new Map();
      inTx = false;
      txHeldKeys.clear();
      this.releaseAllLocks(connId);
    };

    const checkFaults = async (table: string, op: FaultRule['op']) => {
      for (const rule of this.faultRules) {
        if (rule.table && rule.table !== table) continue;
        if (rule.op && rule.op !== op) continue;
        rule.hits += 1;
        if (rule.delayMs) {
          await new Promise((r) => setTimeout(r, rule.delayMs));
        }
        if (rule.afterCount === undefined || rule.hits >= rule.afterCount) {
          if (rule.once) {
            this.faultRules = this.faultRules.filter((r) => r.id !== rule.id);
          }
          throw makeSqlError(
            rule.errorCode || 'ER_INTERNAL_FAULT',
            rule.errorMessage || `Simulated SQL fault on ${op} ${table}`
          );
        }
      }
    };

    const query = async (sqlRaw: string, params: any[] = []): Promise<[any, any]> => {
      this.txStats.queries += 1;
      const sql = sqlRaw.replace(/\s+/g, ' ').trim();
      const upper = sql.toUpperCase();

      // Tiny async yield to ensure concurrent HTTP promises genuinely interleave across awaits
      await Promise.resolve();

      if (upper === 'BEGIN' || upper === 'START TRANSACTION') {
        await beginTransaction();
        return [{ affectedRows: 0 }, []];
      }
      if (upper === 'COMMIT') {
        await commit();
        return [{ affectedRows: 0 }, []];
      }
      if (upper === 'ROLLBACK') {
        await rollback();
        return [{ affectedRows: 0 }, []];
      }
      if (upper.startsWith('CREATE TABLE ')) {
        const cm = sql.match(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?([a-zA-Z0-9_]+)`?/i);
        if (cm && !this.tables.has(cm[1])) {
          this.tables.set(cm[1], new Map());
        }
        return [{ affectedRows: 0 }, []];
      }

      // INSERT INTO table (...) VALUES (...)
      if (upper.startsWith('INSERT INTO ')) {
        const m = sql.match(/^INSERT INTO `?([a-zA-Z0-9_]+)`?\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
        if (!m) throw new Error(`Unsupported INSERT SQL: ${sql}`);
        const table = m[1];
        const cols = splitTopLevelCommas(m[2]).map(cleanIdent);
        const valTokens = splitTopLevelCommas(m[3]);
        await checkFaults(table, 'INSERT');
        if (this.droppedTables.has(table)) {
          throw makeSqlError('ER_NO_SUCH_TABLE', `Table '${table}' doesn't exist`);
        }

        const record: Record<string, any> = {};
        let pIdx = 0;
        for (let i = 0; i < cols.length; i++) {
          const tok = valTokens[i]?.trim();
          if (tok === '?') {
            record[cols[i]] = params[pIdx++];
          } else if (tok?.toUpperCase() === 'NULL') {
            record[cols[i]] = null;
          } else {
            record[cols[i]] = tok;
          }
        }

        const pkCol = TABLE_PRIMARY_KEYS[table] || 'id';
        const pkVal = String(record[pkCol] ?? record.id ?? '');
        const unlock = await acquireRowLock(table, pkVal);
        try {
          const map = getTableMap(table, true);
          const uniqueCols = UNIQUE_KEY_INDEXES[table] || [pkCol];
          for (const uCol of uniqueCols) {
            const candidate = record[uCol];
            if (candidate === undefined || candidate === null || candidate === '') continue;
            for (const existingRow of map.values()) {
              if (existingRow[uCol] === candidate) {
                throw makeSqlError(
                  'ER_DUP_ENTRY',
                  `Duplicate entry '${candidate}' for key '${table}.${uCol}'`
                );
              }
            }
          }
          map.set(pkVal, cloneValue(record));
          markDirty(table, pkVal);
          return [{ affectedRows: 1, insertId: pkVal }, []];
        } finally {
          unlock();
        }
      }

      // REPLACE INTO table (...) VALUES (...)
      if (upper.startsWith('REPLACE INTO ')) {
        const m = sql.match(/^REPLACE INTO `?([a-zA-Z0-9_]+)`?\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
        if (!m) throw new Error(`Unsupported REPLACE SQL: ${sql}`);
        const table = m[1];
        const cols = splitTopLevelCommas(m[2]).map(cleanIdent);
        const valTokens = splitTopLevelCommas(m[3]);
        await checkFaults(table, 'REPLACE');
        if (this.droppedTables.has(table)) {
          throw makeSqlError('ER_NO_SUCH_TABLE', `Table '${table}' doesn't exist`);
        }

        const record: Record<string, any> = {};
        let pIdx = 0;
        for (let i = 0; i < cols.length; i++) {
          const tok = valTokens[i]?.trim();
          if (tok === '?') {
            record[cols[i]] = params[pIdx++];
          } else if (tok?.toUpperCase() === 'NULL') {
            record[cols[i]] = null;
          } else {
            record[cols[i]] = tok;
          }
        }

        const pkCol = TABLE_PRIMARY_KEYS[table] || 'id';
        const pkVal = String(record[pkCol] ?? record.id ?? '');
        const unlock = await acquireRowLock(table, pkVal);
        try {
          const map = getTableMap(table, true);
          map.set(pkVal, cloneValue(record));
          markDirty(table, pkVal);
          return [{ affectedRows: 1 }, []];
        } finally {
          unlock();
        }
      }

      // UPDATE table SET ... WHERE ...
      if (upper.startsWith('UPDATE ')) {
        const m = sql.match(/^UPDATE `?([a-zA-Z0-9_]+)`?\s+SET\s+(.+?)\s+WHERE\s+(.+)$/i);
        if (!m) throw new Error(`Unsupported UPDATE SQL: ${sql}`);
        const table = m[1];
        const setClause = m[2];
        const whereClause = m[3];
        await checkFaults(table, 'UPDATE');
        if (this.droppedTables.has(table)) {
          throw makeSqlError('ER_NO_SUCH_TABLE', `Table '${table}' doesn't exist`);
        }

        const assignments = splitTopLevelCommas(setClause);
        let pIdx = 0;
        const parsedAssigns: Array<{ col: string; fn: (row: Record<string, any>) => any }> = [];
        for (const a of assignments) {
          const eqIdx = a.indexOf('=');
          if (eqIdx <= 0) continue;
          const col = cleanIdent(a.slice(0, eqIdx));
          const expr = a.slice(eqIdx + 1).trim();

          if (expr === '?') {
            const val = params[pIdx++];
            parsedAssigns.push({ col, fn: () => val });
          } else if (/^\d+$/.test(expr)) {
            const num = Number(expr);
            parsedAssigns.push({ col, fn: () => num });
          } else if (/^COALESCE\(`?([a-zA-Z0-9_]+)`?,\s*0\)\s*\+\s*\?$/i.test(expr)) {
            const cm = expr.match(/^COALESCE\(`?([a-zA-Z0-9_]+)`?,\s*0\)\s*\+\s*\?$/i)!;
            const srcCol = cm[1];
            const delta = Number(params[pIdx++] || 0);
            parsedAssigns.push({ col, fn: (row) => Number(row[srcCol] || 0) + delta });
          } else if (/^COALESCE\(`?([a-zA-Z0-9_]+)`?,\s*0\)\s*-\s*\?$/i.test(expr)) {
            const cm = expr.match(/^COALESCE\(`?([a-zA-Z0-9_]+)`?,\s*0\)\s*-\s*\?$/i)!;
            const srcCol = cm[1];
            const delta = Number(params[pIdx++] || 0);
            parsedAssigns.push({ col, fn: (row) => Number(row[srcCol] || 0) - delta });
          } else if (/^GREATEST\(0,\s*COALESCE\(`?([a-zA-Z0-9_]+)`?,\s*0\)\s*-\s*\?\)$/i.test(expr)) {
            const cm = expr.match(/^GREATEST\(0,\s*COALESCE\(`?([a-zA-Z0-9_]+)`?,\s*0\)\s*-\s*\?\)$/i)!;
            const srcCol = cm[1];
            const delta = Number(params[pIdx++] || 0);
            parsedAssigns.push({ col, fn: (row) => Math.max(0, Number(row[srcCol] || 0) - delta) });
          } else if (/^GREATEST\(0,\s*`?([a-zA-Z0-9_]+)`?\s*-\s*\?\)$/i.test(expr)) {
            const cm = expr.match(/^GREATEST\(0,\s*`?([a-zA-Z0-9_]+)`?\s*-\s*\?\)$/i)!;
            const srcCol = cm[1];
            const delta = Number(params[pIdx++] || 0);
            parsedAssigns.push({ col, fn: (row) => Math.max(0, Number(row[srcCol] || 0) - delta) });
          } else {
            throw new Error(`Unsupported SET expression in UPDATE ${table}: ${expr}`);
          }
        }

        const whereParams = params.slice(pIdx);
        const predicate = compileWherePredicate(whereClause, whereParams);
        const pkCol = TABLE_PRIMARY_KEYS[table] || 'id';

        const pkEqMatch = whereClause.match(new RegExp(`^\`?${pkCol}\`?\\s*=\\s*\\?$`, 'i'));
        const unlock = pkEqMatch
          ? await acquireRowLock(table, String(whereParams[0]))
          : () => {};

        try {
          const map = getTableMap(table, true);
          let affected = 0;
          for (const [pk, row] of map.entries()) {
            if (predicate(row)) {
              const rowUnlock = pkEqMatch ? () => {} : await acquireRowLock(table, pk);
              try {
                for (const pa of parsedAssigns) {
                  row[pa.col] = pa.fn(row);
                }
                markDirty(table, pk);
                affected += 1;
              } finally {
                rowUnlock();
              }
            }
          }
          return [{ affectedRows: affected }, []];
        } finally {
          unlock();
        }
      }

      // SELECT ... FROM table ...
      if (upper.startsWith('SELECT ')) {
        const forUpdate = /\bFOR UPDATE$/i.test(sql);
        const cleanedSql = sql.replace(/\s+FOR UPDATE$/i, '').trim();
        const limitMatch = cleanedSql.match(/\s+LIMIT\s+(\d+)$/i);
        const limit = limitMatch ? Number(limitMatch[1]) : undefined;
        const noLimitSql = limitMatch
          ? cleanedSql.slice(0, limitMatch.index).trim()
          : cleanedSql;

        const m = noLimitSql.match(
          /^SELECT\s+(.+?)\s+FROM\s+`?([a-zA-Z0-9_]+)`?(?:\s+WHERE\s+(.+))?$/i
        );
        if (!m) throw new Error(`Unsupported SELECT SQL: ${sql}`);
        const selectCols = m[1].trim();
        const table = m[2];
        const whereClause = m[3];

        await checkFaults(table, 'SELECT');
        if (this.droppedTables.has(table)) {
          throw makeSqlError('ER_NO_SUCH_TABLE', `Table '${table}' doesn't exist`);
        }

        const pkCol = TABLE_PRIMARY_KEYS[table] || 'id';
        let directLockKey: string | null = null;
        if (forUpdate && whereClause) {
          const pkDirect = whereClause.match(new RegExp(`^\`?${pkCol}\`?\\s*=\\s*\\?`, 'i'));
          if (pkDirect) {
            directLockKey = String(params[0]);
          } else if (/^chequeNumber\s*=\s*\?/i.test(whereClause)) {
            directLockKey = `uniq_cheque:${String(params[0])}`;
          } else if (/^fabricId\s*=\s*\?\s+AND\s+branchId\s*=\s*\?/i.test(whereClause)) {
            directLockKey = `branch_sku:${String(params[0])}:${String(params[1])}`;
          } else if (/^supplierId\s*=\s*\?/i.test(whereClause)) {
            directLockKey = `supplier_invs:${String(params[0])}`;
          }
        }

        const unlockDirect =
          forUpdate && directLockKey ? await acquireRowLock(table, directLockKey) : () => {};

        try {
          const map = getTableMap(table, forUpdate);
          const predicate = whereClause ? compileWherePredicate(whereClause, params) : () => true;
          let matched: Record<string, any>[] = [];

          for (const [pk, row] of map.entries()) {
            if (predicate(row)) {
              if (forUpdate && !directLockKey) {
                await acquireRowLock(table, pk);
              }
              matched.push(cloneValue(row));
              if (limit !== undefined && matched.length >= limit) break;
            }
          }

          // Handle aggregate: SELECT COUNT(*) AS cnt
          const countMatch = selectCols.match(/^COUNT\(\*\)\s+AS\s+([a-zA-Z0-9_]+)$/i);
          if (countMatch) {
            const alias = countMatch[1];
            return [[{ [alias]: matched.length }], []];
          }

          // Handle aggregate: SELECT COALESCE(SUM(onHandQty), 0) AS totalQty
          const sumMatch = selectCols.match(/^COALESCE\(SUM\(`?([a-zA-Z0-9_]+)`?\),\s*0\)\s+AS\s+([a-zA-Z0-9_]+)$/i);
          if (sumMatch) {
            const field = sumMatch[1];
            const alias = sumMatch[2];
            const sum = matched.reduce((acc, r) => acc + Number(r[field] || 0), 0);
            return [[{ [alias]: sum }], []];
          }

          if (selectCols !== '*') {
            const cols = splitTopLevelCommas(selectCols).map(cleanIdent);
            matched = matched.map((r) => {
              const proj: Record<string, any> = {};
              for (const c of cols) {
                proj[c] = r[c];
              }
              return proj;
            });
          }

          return [matched, []];
        } finally {
          unlockDirect();
        }
      }

      throw new Error(`AcidSqlCluster: Unsupported SQL statement -> ${sql}`);
    };

    const beginTransaction = async () => {
      if (!inTx) {
        inTx = true;
        txOverlay = new Map();
        this.txStats.begins += 1;
      }
    };

    const commit = async () => {
      commitTx();
    };

    const rollback = async () => {
      rollbackTx();
    };

    const end = async () => {
      if (inTx) {
        rollbackTx();
      } else {
        this.releaseAllLocks(connId);
      }
    };

    return {
      query,
      execute: query,
      beginTransaction,
      commit,
      rollback,
      end,
    } as unknown as mysql.Connection;
  };

  private releaseSingleNonTxLock(connId: number, lockKey: string) {
    this.releaseLockEntry(connId, lockKey);
  }
}

function compileWherePredicate(
  whereClause: string,
  params: any[]
): (row: Record<string, any>) => boolean {
  let pIdx = 0;

  // Handle OR between simple terms (used in staff_users: id = ? OR LOWER(username) = LOWER(?))
  if (/\s+OR\s+/i.test(whereClause) && !/\s+AND\s+/i.test(whereClause)) {
    const orParts = whereClause.split(/\s+OR\s+/i).map((p) => p.trim());
    const compiled = orParts.map((part) => buildSingleTermPredicate(part));
    return (row) => compiled.some((fn) => fn(row));
  }

  const fullBetweenMatch = whereClause
    .trim()
    .match(/^\?\s+BETWEEN\s+`?([a-zA-Z0-9_]+)`?\s+AND\s+`?([a-zA-Z0-9_]+)`?$/i);
  if (fullBetweenMatch) {
    const target = String(params[pIdx++] || '');
    const startCol = fullBetweenMatch[1];
    const endCol = fullBetweenMatch[2];
    return (row) => target >= String(row[startCol] || '') && target <= String(row[endCol] || '');
  }

  const andParts = whereClause.split(/\s+AND\s+/i).map((p) => p.trim());
  const compiled = andParts.map((part) => buildSingleTermPredicate(part));
  return (row) => compiled.every((fn) => fn(row));

  function buildSingleTermPredicate(term: string): (row: Record<string, any>) => boolean {
    const betweenMatch = term.match(/^\?\s+BETWEEN\s+`?([a-zA-Z0-9_]+)`?\s+AND\s+`?([a-zA-Z0-9_]+)`?$/i);
    if (betweenMatch) {
      const target = String(params[pIdx++] || '');
      const startCol = betweenMatch[1];
      const endCol = betweenMatch[2];
      return (row) => target >= String(row[startCol] || '') && target <= String(row[endCol] || '');
    }

    const lowerEqMatch = term.match(/^LOWER\(`?([a-zA-Z0-9_]+)`?\)\s*=\s*LOWER\(\?\)$/i);
    if (lowerEqMatch) {
      const col = lowerEqMatch[1];
      const expected = String(params[pIdx++] ?? '').toLowerCase();
      return (row) => String(row[col] ?? '').toLowerCase() === expected;
    }

    const eqMatch = term.match(/^`?([a-zA-Z0-9_]+)`?\s*=\s*\?$/i);
    if (eqMatch) {
      const col = eqMatch[1];
      const expected = params[pIdx++];
      return (row) => row[col] === expected;
    }

    const neqMatch = term.match(/^`?([a-zA-Z0-9_]+)`?\s*<>\s*\?$/i);
    if (neqMatch) {
      const col = neqMatch[1];
      const expected = params[pIdx++];
      return (row) => row[col] !== expected;
    }

    throw new Error(`AcidSqlCluster: Unsupported WHERE term -> ${term}`);
  }
}
