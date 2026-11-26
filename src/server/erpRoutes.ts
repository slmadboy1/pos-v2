import express from 'express';
import mysql from 'mysql2/promise';
import {
  clearSessionCookie,
  consumeOverrideToken,
  extractErpSessionFromRequest,
  issueOverrideToken,
  issueSessionTokenForUser,
  rolePermitsAction,
  SensitiveActionType,
  setSessionCookie,
  userHasBranchAccess,
  verifyMySqlStaffCredential,
  ErpSessionUser,
} from './erpAuth';
import {
  buildDefaultChartOfAccounts,
  buildPosSaleJournalInput,
  buildReturnJournalInput,
  buildGrnJournalInput,
  buildSupplierInvoiceJournalInput,
  buildSupplierPaymentJournalInput,
  buildStockTransferDispatchJournalInput,
  buildStockTransferReceiptJournalInput,
  buildTailoringConsumptionJournalInput,
  buildPeriodClosingJournalInput,
  CreatePostedJournalInput,
  findAccountByControl,
  validateJournalBalance,
} from '../erp/accountingEngine';
import { buildImmutableAuditEvent } from '../erp/auditEngine';

export interface ErpRouteDependencies {
  app: express.Express;
  signingSecret: string;
  apiRateLimiter: express.RequestHandler;
  getMysqlConfig: (bodyConfig: any) => any;
  isPrivateOrRestrictedHost: (host: string, port: number) => string | null;
  formatMySqlError: (err: any, config: any) => string;
}

async function openMySqlConnection(config: any): Promise<mysql.Connection> {
  return mysql.createConnection({
    ...config,
    connectTimeout: 6000,
  });
}

async function checkIdempotency(
  conn: mysql.Connection,
  idempotencyKey: string
): Promise<{ alreadyProcessed: boolean; resultDocId?: string }> {
  if (!idempotencyKey) return { alreadyProcessed: false };
  try {
    const [rows]: any = await conn.query(
      'SELECT idempotencyKey, status, resultDocId FROM `sync_idempotency_keys` WHERE idempotencyKey = ? LIMIT 1',
      [idempotencyKey]
    );
    const existing = rows?.[0];
    if (existing && (existing.status === 'applied' || existing.status === 'duplicate_ignored')) {
      return { alreadyProcessed: true, resultDocId: existing.resultDocId };
    }
  } catch (err: any) {
    if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
  }
  return { alreadyProcessed: false };
}

async function recordIdempotency(
  conn: mysql.Connection,
  idempotencyKey: string,
  operationType: string,
  resultDocId: string
): Promise<void> {
  if (!idempotencyKey) return;
  try {
    await conn.query(
      'INSERT INTO `sync_idempotency_keys` (idempotencyKey, operationType, status, resultDocId, processedAt) VALUES (?, ?, ?, ?, ?)',
      [idempotencyKey, operationType, 'applied', resultDocId, new Date().toISOString()]
    );
  } catch (err: any) {
    if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
  }
}

async function insertAuditEventSql(conn: mysql.Connection, event: ReturnType<typeof buildImmutableAuditEvent>): Promise<void> {
  try {
    await conn.query(
      'INSERT INTO `audit_events` (`id`, `timestamp`, `actorId`, `actorName`, `actorRole`, `branchId`, `action`, `targetEntity`, `targetId`, `previousValue`, `newValue`, `reason`, `approvedById`, `approvedByName`, `referenceTxId`, `immutable`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
      [
        event.id,
        event.timestamp,
        event.actorId,
        event.actorName,
        event.actorRole,
        event.branchId,
        event.action,
        event.targetEntity,
        event.targetId,
        event.previousValue !== undefined ? JSON.stringify(event.previousValue) : null,
        event.newValue !== undefined ? JSON.stringify(event.newValue) : null,
        event.reason || null,
        event.approvedById || null,
        event.approvedByName || null,
        event.referenceTxId || null,
      ]
    );
  } catch (err: any) {
    if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
  }
}

async function insertJournalAndLinesSql(
  conn: mysql.Connection,
  input: CreatePostedJournalInput
): Promise<{ journalEntryId: string; totalDebit: number; totalCredit: number }> {
  const coa = buildDefaultChartOfAccounts();
  const postingDate = (input.postingDate || new Date().toISOString()).slice(0, 10);

  // Check closed fiscal period if table exists
  try {
    const [fpRows]: any = await conn.query(
      'SELECT id, status, name, code FROM `fiscal_periods` WHERE ? BETWEEN startDate AND endDate LIMIT 1',
      [postingDate]
    );
    const fp = fpRows?.[0];
    if (fp && fp.status === 'closed') {
      throw new Error(`Fiscal period "${fp.name || fp.code}" is closed.`);
    }
  } catch (err: any) {
    if (err?.code !== 'ER_NO_SUCH_TABLE') {
      if (String(err?.message || '').includes('closed')) throw err;
    }
  }

  const nonZeroLines = input.lines.filter(
    (l) => Number(l.debit || 0) > 0 || Number(l.credit || 0) > 0
  );
  const check = validateJournalBalance(
    nonZeroLines.map((l) => ({ debit: Number(l.debit || 0), credit: Number(l.credit || 0) }))
  );
  if (!check.balanced) {
    throw new Error(`UNBALANCED_JOURNAL: DR (${check.totalDebit}) != CR (${check.totalCredit})`);
  }

  const journalEntryId = `je_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const entryNumber = `JE-${postingDate.slice(0, 7).replace('-', '')}-${Math.floor(1000 + Math.random() * 9000)}`;
  const fiscalPeriodId = `fp_${postingDate.slice(0, 7)}`;
  const now = new Date().toISOString();

  await conn.query(
    'INSERT INTO `journal_entries` (`id`, `entryNumber`, `postingDate`, `fiscalPeriodId`, `locationId`, `sourceModule`, `sourceDocumentId`, `sourceReference`, `description`, `status`, `idempotencyKey`, `createdBy`, `createdAt`, `totalDebit`, `totalCredit`, `linesCount`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      journalEntryId,
      entryNumber,
      postingDate,
      fiscalPeriodId,
      input.locationId || 'loc_main',
      input.sourceModule,
      input.sourceDocumentId,
      input.sourceReference || null,
      input.description,
      'posted',
      input.idempotencyKey,
      input.createdBy,
      now,
      check.totalDebit,
      check.totalCredit,
      nonZeroLines.length,
    ]
  );

  for (let i = 0; i < nonZeroLines.length; i += 1) {
    const l = nonZeroLines[i];
    const acct = l.accountId
      ? coa.find((a) => a.id === l.accountId)
      : l.controlType
      ? findAccountByControl(coa, l.controlType)
      : undefined;
    if (!acct) {
      throw new Error(`Unable to resolve Chart of Account for journal line #${i + 1}`);
    }
    await conn.query(
      'INSERT INTO `journal_lines` (`id`, `journalEntryId`, `lineNumber`, `accountId`, `accountCode`, `accountName`, `debit`, `credit`, `locationId`, `partyType`, `partyId`, `taxRateCode`, `memo`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        `jl_${journalEntryId}_${i + 1}`,
        journalEntryId,
        i + 1,
        acct.id,
        acct.code,
        acct.name,
        Number(l.debit || 0),
        Number(l.credit || 0),
        l.locationId || input.locationId || 'loc_main',
        l.partyType || null,
        l.partyId || null,
        l.taxRateCode || null,
        l.memo || null,
      ]
    );
  }

  return { journalEntryId, totalDebit: check.totalDebit, totalCredit: check.totalCredit };
}

async function applyStockMovementSql(
  conn: mysql.Connection,
  params: {
    fabricId: string;
    variantId: string;
    branchId: string;
    warehouseLocationId: string;
    deltaQty: number;
    unitCostIncoming?: number;
    movementType: string;
    referenceDocType: string;
    referenceDocId: string;
    referenceNumber?: string;
    reason?: string;
    actorId: string;
    actorName: string;
    idempotencyKey: string;
    allowNegative?: boolean;
    deltaReserved?: number;
    deltaInTransit?: number;
  }
): Promise<{ unitCostAtEvent: number; totalCostImpact: number; balanceAfter: number }> {
  const balanceId = `${params.fabricId}__${params.variantId || 'base'}__${params.warehouseLocationId}`;
  const [rows]: any = await conn.query(
    'SELECT * FROM `stock_balances` WHERE id = ? LIMIT 1 FOR UPDATE',
    [balanceId]
  );
  const existing = rows?.[0] || {
    id: balanceId,
    fabricId: params.fabricId,
    variantId: params.variantId || 'base',
    branchId: params.branchId,
    warehouseLocationId: params.warehouseLocationId,
    onHandQty: 0,
    reservedQty: 0,
    inTransitQty: 0,
    availableQty: 0,
    avgUnitCost: Number(params.unitCostIncoming || 0),
    totalValuation: 0,
  };

  const prevOnHand = Number(existing.onHandQty || 0);
  const prevReserved = Number(existing.reservedQty || 0);
  const prevInTransit = Number(existing.inTransitQty || 0);
  const prevAvg = Number(existing.avgUnitCost || params.unitCostIncoming || 0);

  if (!params.allowNegative && params.deltaQty < 0) {
    const available = prevOnHand - prevReserved;
    if (available + params.deltaQty < -0.0001) {
      throw new Error(
        `INSUFFICIENT_AVAILABLE_STOCK: SKU ${params.fabricId} has ${available.toFixed(2)} available at ${params.warehouseLocationId}, requested ${Math.abs(params.deltaQty)}.`
      );
    }
  }

  const nextOnHand = Math.max(0, Number((prevOnHand + params.deltaQty).toFixed(4)));
  const nextReserved = Math.max(0, Number((prevReserved + (params.deltaReserved || 0)).toFixed(4)));
  const nextInTransit = Math.max(0, Number((prevInTransit + (params.deltaInTransit || 0)).toFixed(4)));
  const nextAvailable = Number((nextOnHand - nextReserved).toFixed(4));

  let unitCostAtEvent = prevAvg;
  let nextAvgCost = prevAvg;

  if (params.deltaQty > 0 && params.unitCostIncoming !== undefined) {
    unitCostAtEvent = Number(params.unitCostIncoming);
    const totalQty = prevOnHand + params.deltaQty;
    nextAvgCost =
      totalQty > 0
        ? Number(((prevOnHand * prevAvg + params.deltaQty * unitCostAtEvent) / totalQty).toFixed(4))
        : unitCostAtEvent;
  }

  const totalCostImpact = Number((Math.abs(params.deltaQty) * unitCostAtEvent).toFixed(2));
  const nextValuation = Number((nextOnHand * nextAvgCost).toFixed(2));
  const now = new Date().toISOString();

  await conn.query(
    'REPLACE INTO `stock_balances` (`id`, `fabricId`, `variantId`, `branchId`, `warehouseLocationId`, `onHandQty`, `reservedQty`, `inTransitQty`, `availableQty`, `avgUnitCost`, `totalValuation`, `updatedAt`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      balanceId,
      params.fabricId,
      params.variantId || 'base',
      params.branchId,
      params.warehouseLocationId,
      nextOnHand,
      nextReserved,
      nextInTransit,
      nextAvailable,
      nextAvgCost,
      nextValuation,
      now,
    ]
  );

  const movId = `mov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await conn.query(
    'INSERT INTO `stock_movements` (`id`, `movementNumber`, `timestamp`, `fabricId`, `variantId`, `branchId`, `fromWarehouseLocationId`, `toWarehouseLocationId`, `deltaQty`, `balanceAfter`, `movementType`, `unitCostAtEvent`, `totalCostImpact`, `referenceDocType`, `referenceDocId`, `referenceNumber`, `reason`, `actorId`, `actorName`, `idempotencyKey`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      movId,
      `MOV-${Date.now().toString().slice(-6)}`,
      now,
      params.fabricId,
      params.variantId || 'base',
      params.branchId,
      params.deltaQty < 0 ? params.warehouseLocationId : null,
      params.deltaQty > 0 ? params.warehouseLocationId : null,
      params.deltaQty,
      nextOnHand,
      params.movementType,
      unitCostAtEvent,
      totalCostImpact,
      params.referenceDocType,
      params.referenceDocId,
      params.referenceNumber || null,
      params.reason || null,
      params.actorId,
      params.actorName,
      `${params.idempotencyKey}__${params.fabricId}__${params.variantId || 'base'}`,
    ]
  );

  return { unitCostAtEvent, totalCostImpact, balanceAfter: nextOnHand };
}

export function registerErpServerRoutes(deps: ErpRouteDependencies): void {
  const { app, signingSecret, apiRateLimiter, getMysqlConfig, isPrivateOrRestrictedHost, formatMySqlError } = deps;

  function requireErpSession(
    req: express.Request,
    res: express.Response,
    action?: SensitiveActionType,
    branchId?: string
  ): ErpSessionUser | null {
    const session = extractErpSessionFromRequest(req, signingSecret);
    if (!session) {
      res.status(401).json({ success: false, code: 'UNAUTHORIZED', error: 'Verified ERP staff session required.' });
      return null;
    }
    if (branchId && !userHasBranchAccess(session, branchId)) {
      res.status(403).json({
        success: false,
        code: 'BRANCH_SCOPE_DENIED',
        error: `User is assigned to branch "${session.assignedLocationId}" and cannot mutate branch "${branchId}".`,
      });
      return null;
    }
    if (action && !rolePermitsAction(session.role, action)) {
      const overrideToken = String(req.headers['x-erp-override'] || req.body?.overrideToken || '');
      if (!overrideToken) {
        res.status(403).json({
          success: false,
          code: 'OVERRIDE_REQUIRED',
          error: `Role "${session.role}" requires Manager/Admin override authorization for "${action}".`,
        });
        return null;
      }
      const ovrCheck = consumeOverrideToken(overrideToken, action, branchId || session.assignedLocationId, signingSecret);
      if (!ovrCheck.valid) {
        res.status(403).json({
          success: false,
          code: 'INVALID_OVERRIDE',
          error: ovrCheck.reason || 'Manager override verification failed.',
        });
        return null;
      }
    }
    return session;
  }

  // -------------------------------------------------------------
  // 1. Server-Verified Credential Login & Single-Use Override Tokens
  // -------------------------------------------------------------
  app.post('/api/auth/login', apiRateLimiter, async (req, res) => {
    const { username, password, pin, config: userConfig } = req.body || {};
    if (!username || (!password && !pin)) {
      return res.status(400).json({ success: false, error: 'Username and password or PIN are required.' });
    }

    const cfg = getMysqlConfig(userConfig);
    if (userConfig?.activeProvider === 'mysql' && cfg.host && !isPrivateOrRestrictedHost(cfg.host, Number(cfg.port || 3306))) {
      let conn: mysql.Connection | null = null;
      try {
        conn = await openMySqlConnection(cfg);
        const result = await verifyMySqlStaffCredential({ conn, usernameOrId: String(username), password, pin });
        await conn.end();
        conn = null;
        if (!result.ok || !result.user) {
          return res.status(401).json({ success: false, error: result.error || 'Authentication failed.' });
        }
        const token = issueSessionTokenForUser(result.user, signingSecret);
        setSessionCookie(res, token);
        return res.json({ success: true, token, user: result.user });
      } catch (err: any) {
        if (conn) try { await conn.end(); } catch {}
        return res.status(500).json({ success: false, error: formatMySqlError(err, cfg) });
      }
    }

    return res.status(400).json({
      success: false,
      error: 'MySQL credential login endpoint requires MySQL database configuration.',
    });
  });

  app.post('/api/auth/verify-override', apiRateLimiter, async (req, res) => {
    const { staffIdOrUsername, pin, password, action, branchId, config: userConfig } = req.body || {};
    if (!staffIdOrUsername || (!pin && !password) || !action) {
      return res.status(400).json({ success: false, error: 'Approver credentials, PIN/password, and action are required.' });
    }
    const cfg = getMysqlConfig(userConfig);
    if (userConfig?.activeProvider === 'mysql' && cfg.host && !isPrivateOrRestrictedHost(cfg.host, Number(cfg.port || 3306))) {
      let conn: mysql.Connection | null = null;
      try {
        conn = await openMySqlConnection(cfg);
        const resAuth = await verifyMySqlStaffCredential({
          conn,
          usernameOrId: String(staffIdOrUsername),
          password,
          pin,
        });
        await conn.end();
        conn = null;
        if (!resAuth.ok || !resAuth.user) {
          return res.status(401).json({ success: false, error: resAuth.error || 'Approver verification failed.' });
        }
        if (!rolePermitsAction(resAuth.user.role, action as SensitiveActionType)) {
          return res.status(403).json({
            success: false,
            error: `Approver "${resAuth.user.name}" (${resAuth.user.role}) is not authorized for "${action}".`,
          });
        }
        const overrideToken = issueOverrideToken(resAuth.user, action, branchId || 'all', signingSecret);
        return res.json({
          success: true,
          overrideToken,
          approver: {
            id: resAuth.user.id,
            name: resAuth.user.name,
            role: resAuth.user.role,
          },
        });
      } catch (err: any) {
        if (conn) try { await conn.end(); } catch {}
        return res.status(500).json({ success: false, error: formatMySqlError(err, cfg) });
      }
    }
    return res.status(400).json({ success: false, error: 'Override verification requires active MySQL connection.' });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    return res.json({ success: true });
  });

  app.get('/api/auth/session', (req, res) => {
    const session = extractErpSessionFromRequest(req, signingSecret);
    if (!session) {
      return res.status(401).json({ authenticated: false });
    }
    return res.json({ authenticated: true, session });
  });

  // -------------------------------------------------------------
  // 2. Transactional ACID ERP Endpoints (MySQL Multi-Table Locks)
  // -------------------------------------------------------------
  async function runMySqlErpTx(
    req: express.Request,
    res: express.Response,
    action: SensitiveActionType | undefined,
    branchId: string,
    idempotencyKey: string,
    operationType: string,
    work: (conn: mysql.Connection, session: ErpSessionUser) => Promise<{ docId: string; extra?: Record<string, any> }>
  ) {
    const session = requireErpSession(req, res, action, branchId);
    if (!session) return;

    const cfg = getMysqlConfig(req.body?.config);
    const firewallViolation = isPrivateOrRestrictedHost(cfg.host, Number(cfg.port || 3306));
    if (firewallViolation) {
      return res.status(400).json({ success: false, error: firewallViolation });
    }

    let conn: mysql.Connection | null = null;
    try {
      conn = await openMySqlConnection(cfg);
      await conn.beginTransaction();

      const dup = await checkIdempotency(conn, idempotencyKey);
      if (dup.alreadyProcessed) {
        await conn.commit();
        await conn.end();
        return res.json({
          success: true,
          status: 'duplicate_ignored',
          resultDocId: dup.resultDocId,
          message: 'Operation already applied (idempotent replay).',
        });
      }

      const result = await work(conn, session);
      await recordIdempotency(conn, idempotencyKey, operationType, result.docId);
      await conn.commit();
      await conn.end();
      conn = null;

      return res.json({
        success: true,
        status: 'applied',
        resultDocId: result.docId,
        ...(result.extra || {}),
      });
    } catch (err: any) {
      if (conn) {
        try { await conn.rollback(); } catch {}
        try { await conn.end(); } catch {}
      }
      const message = err?.message || 'Transactional ERP operation failed';
      const status = message.startsWith('INSUFFICIENT_') || message.startsWith('UNBALANCED_') ? 409 : 400;
      return res.status(status).json({ success: false, error: message, code: err?.code });
    }
  }

  app.post('/api/erp/sales/post', apiRateLimiter, async (req, res) => {
    const { sale, idempotencyKey } = req.body || {};
    if (!sale || !sale.id || !sale.locationId) {
      return res.status(400).json({ success: false, error: 'Valid sale payload required.' });
    }
    const requiresOverride = Number(sale.discountAmount || 0) > 0;
    await runMySqlErpTx(
      req,
      res,
      requiresOverride ? 'discount_override' : undefined,
      sale.locationId,
      idempotencyKey || sale.idempotencyKey || `sale_${sale.id}`,
      'sale',
      async (conn, session) => {
        const lines: Array<{ fabricId: string; variantId: string; qty: number; warehouseLocationId: string }> =
          (sale.items || []).map((item: any) => ({
            fabricId: item.fabricId,
            variantId: item.variantId || 'base',
            qty: Number(item.quantity || 0),
            warehouseLocationId: item.warehouseLocationId || `wh_${sale.locationId}_showroom`,
          }));

        let totalCogs = 0;
        for (const line of lines) {
          const mov = await applyStockMovementSql(conn, {
            fabricId: line.fabricId,
            variantId: line.variantId,
            branchId: sale.locationId,
            warehouseLocationId: line.warehouseLocationId,
            deltaQty: -Math.abs(line.qty),
            movementType: 'sale',
            referenceDocType: 'sale',
            referenceDocId: sale.id,
            referenceNumber: sale.invoiceNumber,
            actorId: session.staffId,
            actorName: session.name || session.username,
            idempotencyKey: idempotencyKey || sale.id,
          });
          totalCogs += mov.totalCostImpact;
        }

        const journalInput = buildPosSaleJournalInput(
          {
            ...sale,
            costOfGoodsSold: totalCogs,
            idempotencyKey: idempotencyKey || sale.idempotencyKey || `je_sale_${sale.id}`,
          },
          totalCogs,
          session.name || session.username
        );
        const je = await insertJournalAndLinesSql(conn, journalInput);

        await conn.query(
          'REPLACE INTO `sales` (`id`, `invoiceNumber`, `date`, `locationId`, `customerId`, `customerName`, `subtotal`, `discountAmount`, `taxTotal`, `grandTotal`, `paymentMethod`, `paymentStatus`, `costOfGoodsSold`, `journalEntryId`, `items`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            sale.id,
            sale.invoiceNumber,
            sale.date,
            sale.locationId,
            sale.customerId || null,
            sale.customerName || 'Walk-in',
            Number(sale.subtotal || 0),
            Number(sale.discountAmount || 0),
            Number(sale.taxTotal || 0),
            Number(sale.grandTotal || 0),
            sale.paymentMethod || 'cash',
            sale.paymentStatus || 'paid',
            totalCogs,
            je.journalEntryId,
            JSON.stringify(sale.items || []),
          ]
        );

        await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: sale.locationId,
            action: 'SALE_POSTED',
            targetEntity: 'sales',
            targetId: sale.id,
            newValue: { grandTotal: sale.grandTotal, cogs: totalCogs, journalEntryId: je.journalEntryId },
            referenceTxId: sale.invoiceNumber,
          })
        );

        return { docId: sale.id, extra: { costOfGoodsSold: totalCogs, journalEntryId: je.journalEntryId } };
      }
    );
  });

  app.post('/api/erp/returns/post', apiRateLimiter, async (req, res) => {
    const { returnRecord, restockCogs, idempotencyKey } = req.body || {};
    if (!returnRecord?.id || !returnRecord?.locationId) {
      return res.status(400).json({ success: false, error: 'Valid returnRecord required.' });
    }
    await runMySqlErpTx(
      req,
      res,
      'refund_return',
      returnRecord.locationId,
      idempotencyKey || `ret_${returnRecord.id}`,
      'return',
      async (conn, session) => {
        let computedRestockCogs = Number(restockCogs || 0);
        if (computedRestockCogs === 0 && Array.isArray(returnRecord.returnedItems)) {
          for (const ri of returnRecord.returnedItems) {
            const mov = await applyStockMovementSql(conn, {
              fabricId: ri.fabricId,
              variantId: ri.variantId || 'base',
              branchId: returnRecord.locationId,
              warehouseLocationId: `wh_${returnRecord.locationId}_returns`,
              deltaQty: Math.abs(Number(ri.quantity || 0)),
              unitCostIncoming: Number(ri.costAtSale || 0),
              movementType: 'return',
              referenceDocType: 'return',
              referenceDocId: returnRecord.id,
              referenceNumber: returnRecord.returnNumber,
              actorId: session.staffId,
              actorName: session.name || session.username,
              idempotencyKey: idempotencyKey || returnRecord.id,
            });
            computedRestockCogs += mov.totalCostImpact;
          }
        }
        const journalInput = buildReturnJournalInput({
          ret: returnRecord,
          restockedCostTotal: computedRestockCogs,
          taxReversedTotal: Number(returnRecord.taxReversedTotal ?? returnRecord.taxTotal ?? 0),
          createdBy: session.name || session.username,
        });
        const je = await insertJournalAndLinesSql(conn, journalInput);
        await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: returnRecord.locationId,
            action: 'RETURN_POSTED',
            targetEntity: 'returns',
            targetId: returnRecord.id,
            newValue: { totalRefundValue: returnRecord.totalRefundValue, journalEntryId: je.journalEntryId },
            referenceTxId: returnRecord.returnNumber,
          })
        );
        return { docId: returnRecord.id, extra: { journalEntryId: je.journalEntryId } };
      }
    );
  });

  app.post('/api/erp/inventory/adjust', apiRateLimiter, async (req, res) => {
    const { fabricId, variantId, branchId, warehouseLocationId, deltaQty, unitCost, movementType, reason, idempotencyKey } = req.body || {};
    if (!fabricId || !branchId || !Number.isFinite(Number(deltaQty))) {
      return res.status(400).json({ success: false, error: 'fabricId, branchId, and finite deltaQty are required.' });
    }
    await runMySqlErpTx(
      req,
      res,
      'stock_adjustment',
      branchId,
      idempotencyKey || `adj_${fabricId}_${Date.now()}`,
      'stock_adjustment',
      async (conn, session) => {
        const mov = await applyStockMovementSql(conn, {
          fabricId,
          variantId: variantId || 'base',
          branchId,
          warehouseLocationId: warehouseLocationId || `wh_${branchId}_showroom`,
          deltaQty: Number(deltaQty),
          unitCostIncoming: unitCost !== undefined ? Number(unitCost) : undefined,
          movementType: movementType || 'stock_adjustment',
          referenceDocType: 'stock_adjustment',
          referenceDocId: idempotencyKey || `adj_${Date.now()}`,
          reason: reason || 'Manual stock adjustment',
          actorId: session.staffId,
          actorName: session.name || session.username,
          idempotencyKey: idempotencyKey || `adj_${fabricId}_${Date.now()}`,
        });
        await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId,
            action: 'STOCK_ADJUSTED',
            targetEntity: 'stock_balances',
            targetId: `${fabricId}__${variantId || 'base'}`,
            newValue: { deltaQty, balanceAfter: mov.balanceAfter },
            reason,
          })
        );
        return { docId: `${fabricId}__${variantId || 'base'}`, extra: mov };
      }
    );
  });

  app.post('/api/erp/transfers/dispatch', apiRateLimiter, async (req, res) => {
    const { transferId, stnNumber, fromBranchId, toBranchId, items, idempotencyKey } = req.body || {};
    if (!transferId || !fromBranchId || !toBranchId || !Array.isArray(items)) {
      return res.status(400).json({ success: false, error: 'transferId, fromBranchId, toBranchId, and items[] required.' });
    }
    await runMySqlErpTx(
      req,
      res,
      'transfer_dispatch',
      fromBranchId,
      idempotencyKey || `tr_out_${transferId}`,
      'stock_transfer_out',
      async (conn, session) => {
        let totalTransferCost = 0;
        for (const item of items) {
          const mov = await applyStockMovementSql(conn, {
            fabricId: item.fabricId,
            variantId: item.variantId || 'base',
            branchId: fromBranchId,
            warehouseLocationId: item.warehouseLocationId || `wh_${fromBranchId}_showroom`,
            deltaQty: -Math.abs(Number(item.quantity || 0)),
            deltaInTransit: Math.abs(Number(item.quantity || 0)),
            movementType: 'transfer_out',
            referenceDocType: 'stock_transfer',
            referenceDocId: transferId,
            referenceNumber: stnNumber,
            actorId: session.staffId,
            actorName: session.name || session.username,
            idempotencyKey: idempotencyKey || transferId,
          });
          totalTransferCost += mov.totalCostImpact;
        }
        const je = await insertJournalAndLinesSql(
          conn,
          buildStockTransferDispatchJournalInput({
            stnId: transferId,
            stnNumber: stnNumber || transferId,
            fromLocationId: fromBranchId,
            date: new Date().toISOString().slice(0, 10),
            totalTransferCost,
            createdBy: session.name || session.username,
          })
        );
        return { docId: transferId, extra: { totalTransferCost, journalEntryId: je.journalEntryId } };
      }
    );
  });

  app.post('/api/erp/transfers/receive', apiRateLimiter, async (req, res) => {
    const { transferId, stnNumber, fromBranchId, toBranchId, items, idempotencyKey } = req.body || {};
    if (!transferId || !toBranchId || !Array.isArray(items)) {
      return res.status(400).json({ success: false, error: 'transferId, toBranchId, and items[] required.' });
    }
    await runMySqlErpTx(
      req,
      res,
      'transfer_receive',
      toBranchId,
      idempotencyKey || `tr_in_${transferId}`,
      'stock_transfer_in',
      async (conn, session) => {
        let totalReceivedCost = 0;
        for (const item of items) {
          const qty = Math.abs(Number(item.receivedQty ?? item.quantity ?? 0));
          if (fromBranchId) {
            await applyStockMovementSql(conn, {
              fabricId: item.fabricId,
              variantId: item.variantId || 'base',
              branchId: fromBranchId,
              warehouseLocationId: `wh_${fromBranchId}_showroom`,
              deltaQty: 0,
              deltaInTransit: -qty,
              allowNegative: true,
              movementType: 'transfer_out',
              referenceDocType: 'stock_transfer_clear',
              referenceDocId: transferId,
              actorId: session.staffId,
              actorName: session.name || session.username,
              idempotencyKey: `${idempotencyKey || transferId}_clear`,
            });
          }
          const mov = await applyStockMovementSql(conn, {
            fabricId: item.fabricId,
            variantId: item.variantId || 'base',
            branchId: toBranchId,
            warehouseLocationId: item.warehouseLocationId || `wh_${toBranchId}_showroom`,
            deltaQty: qty,
            unitCostIncoming: Number(item.unitCost || 0),
            movementType: 'transfer_in',
            referenceDocType: 'stock_transfer',
            referenceDocId: transferId,
            referenceNumber: stnNumber,
            actorId: session.staffId,
            actorName: session.name || session.username,
            idempotencyKey: idempotencyKey || transferId,
          });
          totalReceivedCost += mov.totalCostImpact;
        }
        const je = await insertJournalAndLinesSql(
          conn,
          buildStockTransferReceiptJournalInput({
            stnId: transferId,
            stnNumber: stnNumber || transferId,
            fromLocationId: fromBranchId || toBranchId,
            toLocationId: toBranchId,
            date: new Date().toISOString().slice(0, 10),
            receivedCost: totalReceivedCost,
            shortageLossCost: Number(req.body?.shortageLossCost || 0),
            createdBy: session.name || session.username,
          })
        );
        return { docId: transferId, extra: { totalReceivedCost, journalEntryId: je.journalEntryId } };
      }
    );
  });

  app.post('/api/erp/purchasing/grn', apiRateLimiter, async (req, res) => {
    const { grn, idempotencyKey } = req.body || {};
    if (!grn?.id || !grn?.locationId || !Array.isArray(grn.items)) {
      return res.status(400).json({ success: false, error: 'Valid GRN payload with items[] required.' });
    }
    await runMySqlErpTx(
      req,
      res,
      'grn_receive',
      grn.locationId,
      idempotencyKey || `grn_${grn.id}`,
      'po_receive',
      async (conn, session) => {
        let inventoryAmount = 0;
        for (const item of grn.items) {
          const acceptedQty = Number(item.acceptedQty ?? item.receivedQty ?? 0);
          if (acceptedQty <= 0) continue;
          const mov = await applyStockMovementSql(conn, {
            fabricId: item.fabricId,
            variantId: item.variantId || 'base',
            branchId: grn.locationId,
            warehouseLocationId: `wh_${grn.locationId}_backstore`,
            deltaQty: acceptedQty,
            unitCostIncoming: Number(item.unitCost || 0),
            movementType: 'purchase_receipt',
            referenceDocType: 'grn',
            referenceDocId: grn.id,
            referenceNumber: grn.grnNumber,
            actorId: session.staffId,
            actorName: session.name || session.username,
            idempotencyKey: idempotencyKey || grn.id,
          });
          inventoryAmount += mov.totalCostImpact;
        }

        const je = await insertJournalAndLinesSql(
          conn,
          buildGrnJournalInput({
            grnId: grn.id,
            grnNumber: grn.grnNumber || grn.id,
            supplierId: grn.supplierId || '',
            supplierName: grn.supplierName || 'Supplier',
            locationId: grn.locationId,
            date: grn.receivedDate || new Date().toISOString().slice(0, 10),
            acceptedAmount: inventoryAmount || Number(grn.totalAcceptedValue || 0),
            createdBy: session.name || session.username,
          })
        );
        return { docId: grn.id, extra: { inventoryAmount, journalEntryId: je.journalEntryId } };
      }
    );
  });

  app.post('/api/erp/purchasing/invoice', apiRateLimiter, async (req, res) => {
    const { invoice, idempotencyKey } = req.body || {};
    if (!invoice?.id || !invoice?.locationId) {
      return res.status(400).json({ success: false, error: 'Valid SupplierInvoice payload required.' });
    }
    await runMySqlErpTx(
      req,
      res,
      'supplier_payment',
      invoice.locationId,
      idempotencyKey || `sinv_${invoice.id}`,
      'supplier_invoice',
      async (conn, session) => {
        const je = await insertJournalAndLinesSql(
          conn,
          buildSupplierInvoiceJournalInput(invoice, session.name || session.username)
        );
        await conn.query(
          'REPLACE INTO `supplier_invoices` (`id`, `invoiceNumber`, `supplierBillNumber`, `supplierId`, `supplierName`, `purchaseOrderId`, `poNumber`, `grnId`, `grnNumber`, `locationId`, `invoiceDate`, `dueDate`, `lines`, `subtotal`, `taxTotal`, `grandTotal`, `paidAmount`, `balanceDue`, `threeWayMatchStatus`, `matchVarianceAmount`, `status`, `journalEntryId`, `createdBy`, `createdAt`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            invoice.id,
            invoice.invoiceNumber,
            invoice.supplierBillNumber,
            invoice.supplierId,
            invoice.supplierName,
            invoice.purchaseOrderId || null,
            invoice.poNumber || null,
            invoice.grnId || null,
            invoice.grnNumber || null,
            invoice.locationId,
            invoice.invoiceDate,
            invoice.dueDate,
            JSON.stringify(invoice.lines || []),
            Number(invoice.subtotal || 0),
            Number(invoice.taxTotal || 0),
            Number(invoice.grandTotal || 0),
            Number(invoice.paidAmount || 0),
            Number(invoice.balanceDue || 0),
            invoice.threeWayMatchStatus || 'matched',
            Number(invoice.matchVarianceAmount || 0),
            invoice.status || 'posted',
            je.journalEntryId,
            session.name || session.username,
            invoice.createdAt || new Date().toISOString(),
          ]
        );
        return { docId: invoice.id, extra: { journalEntryId: je.journalEntryId } };
      }
    );
  });

  app.post('/api/erp/purchasing/payment', apiRateLimiter, async (req, res) => {
    const { paymentId, supplierId, locationId, date, amount, paymentMethod, referenceNumber, allocations, idempotencyKey } = req.body || {};
    if (!paymentId || !supplierId || !locationId || !Number.isFinite(Number(amount))) {
      return res.status(400).json({ success: false, error: 'Valid supplier payment payload required.' });
    }
    await runMySqlErpTx(
      req,
      res,
      'supplier_payment',
      locationId,
      idempotencyKey || `spay_${paymentId}`,
      'supplier_payment',
      async (conn, session) => {
        const je = await insertJournalAndLinesSql(
          conn,
          buildSupplierPaymentJournalInput({
            txId: paymentId,
            supplierId,
            supplierName: req.body?.supplierName || 'Supplier',
            locationId,
            date: date || new Date().toISOString().slice(0, 10),
            amount: Number(amount),
            paymentMethod: paymentMethod || 'bank_transfer',
            referenceNumber,
            createdBy: session.name || session.username,
          })
        );
        if (Array.isArray(allocations)) {
          for (const alloc of allocations) {
            await conn.query(
              'REPLACE INTO `payment_allocations` (`id`, `paymentTransactionId`, `supplierInvoiceId`, `supplierId`, `allocatedAmount`, `allocatedDate`, `createdBy`) VALUES (?, ?, ?, ?, ?, ?, ?)',
              [
                alloc.id || `pa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                paymentId,
                alloc.supplierInvoiceId,
                supplierId,
                Number(alloc.allocatedAmount || 0),
                date || new Date().toISOString().slice(0, 10),
                session.name || session.username,
              ]
            );
          }
        }
        return { docId: paymentId, extra: { journalEntryId: je.journalEntryId } };
      }
    );
  });

  app.post('/api/erp/tailoring/consume', apiRateLimiter, async (req, res) => {
    const { orderId, fabricId, variantId, branchId, metersConsumed, warehouseLocationId, idempotencyKey } = req.body || {};
    if (!orderId || !fabricId || !branchId || !Number.isFinite(Number(metersConsumed))) {
      return res.status(400).json({ success: false, error: 'orderId, fabricId, branchId, and metersConsumed required.' });
    }
    await runMySqlErpTx(
      req,
      res,
      'tailoring_consume',
      branchId,
      idempotencyKey || `tail_${orderId}_${fabricId}`,
      'tailoring_consumption',
      async (conn, session) => {
        const mov = await applyStockMovementSql(conn, {
          fabricId,
          variantId: variantId || 'base',
          branchId,
          warehouseLocationId: warehouseLocationId || `wh_${branchId}_showroom`,
          deltaQty: -Math.abs(Number(metersConsumed)),
          movementType: 'tailoring_consumption',
          referenceDocType: 'tailoring_order',
          referenceDocId: orderId,
          actorId: session.staffId,
          actorName: session.name || session.username,
          idempotencyKey: idempotencyKey || `tail_${orderId}`,
        });
        const je = await insertJournalAndLinesSql(
          conn,
          buildTailoringConsumptionJournalInput({
            order: {
              id: orderId,
              orderNumber: req.body?.orderNumber || orderId,
              locationId: branchId,
              bookingDate: req.body?.bookingDate || new Date().toISOString(),
            } as any,
            materialCost: mov.totalCostImpact,
            createdBy: session.name || session.username,
          })
        );
        return {
          docId: orderId,
          extra: {
            actualMaterialCost: mov.totalCostImpact,
            unitCostAtEvent: mov.unitCostAtEvent,
            journalEntryId: je.journalEntryId,
          },
        };
      }
    );
  });

  app.post('/api/erp/accounting/journal', apiRateLimiter, async (req, res) => {
    const { entry, idempotencyKey } = req.body || {};
    if (!entry?.locationId || !Array.isArray(entry?.lines)) {
      return res.status(400).json({ success: false, error: 'Valid balanced journal entry with lines[] required.' });
    }
    await runMySqlErpTx(
      req,
      res,
      'journal_post',
      entry.locationId,
      idempotencyKey || entry.idempotencyKey || `man_je_${Date.now()}`,
      'manual_journal',
      async (conn, session) => {
        const je = await insertJournalAndLinesSql(conn, {
          ...entry,
          createdBy: session.name || session.username,
          idempotencyKey: idempotencyKey || entry.idempotencyKey || `man_je_${Date.now()}`,
        });
        return { docId: je.journalEntryId, extra: je };
      }
    );
  });

  app.post('/api/erp/accounting/close-period', apiRateLimiter, async (req, res) => {
    const { fiscalPeriod, locationId, idempotencyKey } = req.body || {};
    if (!fiscalPeriod?.id || !locationId) {
      return res.status(400).json({ success: false, error: 'fiscalPeriod and locationId required.' });
    }
    await runMySqlErpTx(
      req,
      res,
      'period_close',
      locationId,
      idempotencyKey || `close_${fiscalPeriod.id}`,
      'period_close',
      async (conn, session) => {
        const [entryRows]: any = await conn.query('SELECT * FROM `journal_entries`');
        const [lineRows]: any = await conn.query('SELECT * FROM `journal_lines`');
        const closingResult = buildPeriodClosingJournalInput({
          coa: buildDefaultChartOfAccounts(),
          entries: entryRows || [],
          lines: lineRows || [],
          fiscalPeriod,
          locationId,
          closedBy: session.name || session.username,
        });
        let closingJournalEntryId: string | null = null;
        if (closingResult.journalInput) {
          const je = await insertJournalAndLinesSql(conn, closingResult.journalInput);
          closingJournalEntryId = je.journalEntryId;
        }
        await conn.query(
          'REPLACE INTO `fiscal_periods` (`id`, `code`, `name`, `startDate`, `endDate`, `status`, `closedAt`, `closedBy`, `closingJournalEntryId`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            fiscalPeriod.id,
            fiscalPeriod.code,
            fiscalPeriod.name,
            fiscalPeriod.startDate,
            fiscalPeriod.endDate,
            'closed',
            new Date().toISOString(),
            session.name || session.username,
            closingJournalEntryId,
          ]
        );
        return {
          docId: fiscalPeriod.id,
          extra: { closingJournalEntryId, netProfitClosed: closingResult.netProfitClosed },
        };
      }
    );
  });
}
