import express from 'express';
import mysql from 'mysql2/promise';
import {
  clearSessionCookie,
  consumeOverrideTokenPersistent,
  ErpOverrideClaims,
  ErpSessionUser,
  extractErpSessionFromRequest,
  issueOverrideToken,
  issueSessionTokenForUser,
  markOverrideConsumedInMemory,
  resolveMySqlLiveStaff,
  revokeMySqlStaffSessions,
  rolePermitsAction,
  SensitiveActionType,
  setSessionCookie,
  userHasBranchAccess,
  verifyErpToken,
  verifyMySqlStaffCredential,
} from './erpAuth';
import {
  isProductionNodeEnv,
  resolveAuthoritativeBackendConstraint,
  sanitizeServerErrorMessage,
} from './runtimeConfig';
import {
  buildCashExpenseJournalInput,
  buildCustomerPaymentJournalInput,
  buildDefaultChartOfAccounts,
  buildGrnJournalInput,
  buildPeriodClosingJournalInput,
  buildPosSaleJournalInput,
  buildReturnJournalInput,
  buildSaleVoidJournalInput,
  buildStockTransferDispatchJournalInput,
  buildStockTransferReceiptJournalInput,
  buildSupplierInvoiceJournalInput,
  buildSupplierPaymentJournalInput,
  buildTailoringConsumptionJournalInput,
  CreatePostedJournalInput,
  findAccountByControl,
  validateJournalBalance,
} from '../erp/accountingEngine';
import { buildImmutableAuditEvent } from '../erp/auditEngine';
import {
  normalizeGrnLineItem,
  normalizeSaleLineItem,
  normalizeTailoringOrderConsumption,
  normalizeTransferLineItem,
  validateSalePayloadPreLedger,
} from '../erp/canonicalContracts';
import { ErpMutationDelta } from '../erp/erpOrchestrator';
import { runErpIntegrityCheck } from '../erp/integrityChecker';
import { allocatePaymentAcrossSupplierInvoices, evaluateThreeWayMatch } from '../erp/purchasingEngine';
import { getDefaultWarehouseId } from '../erp/warehouseEngine';
import {
  AuditEvent,
  InventoryCostSnapshot,
  JournalEntry,
  JournalLine,
  StockBalance,
  StockMovement,
  StockMovementType,
} from '../types';
import {
  getAdminAuth,
  getAdminFirestore,
  isFirestoreAdminPermissionError,
} from './firebaseAdmin';
import {
  FirebaseAdminAuthLike,
  FirestoreAdminLike,
  resolveFirestoreLiveStaff,
  revokeFirestoreStaffSessions,
  syncFirestoreTerminalSessionDoc,
  verifyFirestoreStaffCredential,
} from './firestoreAuth';
import {
  AdminErpTxResult,
  executeAdminFirestoreAuditEvent,
  executeAdminFirestoreCashExpense,
  executeAdminFirestoreChequeStatus,
  executeAdminFirestoreCustomerPayment,
  executeAdminFirestoreGrn,
  executeAdminFirestoreManualJournal,
  executeAdminFirestorePeriodClose,
  executeAdminFirestoreReturn,
  executeAdminFirestoreSale,
  executeAdminFirestoreSaleVoid,
  executeAdminFirestoreStockAdjust,
  executeAdminFirestoreSupplierInvoice,
  executeAdminFirestoreSupplierPayment,
  executeAdminFirestoreTailoringConsume,
  executeAdminFirestoreTransferDispatch,
  executeAdminFirestoreTransferReceipt,
  executeFirestoreOperationalBatch,
  runAdminFirestoreIntegrityCheck,
} from './firestoreErpEngine';
import {
  buildServerSaleCashTx,
  buildServerSaleCreditTx,
  reconcileSaleAgainstServerAuthority,
  SaleValidationSecurityError,
} from './saleSecurityEngine';
import {
  createCustomerCreditTxSql,
  insertChequeStrictSql,
  insertPaymentAllocationStrictSql,
  insertReturnStrictSql,
  insertReturnVoucherStrictSql,
  insertSaleStrictSql,
  insertSupplierTransactionStrictSql,
  recordCashMovementSql,
  recordInterBranchSettlementSql,
  redeemReturnVoucherSql,
  updateBankBalanceScopedSql,
  updateOriginalSaleReturnStatusSql,
  updateShiftNonSaleCashSql,
  updateShiftSalesSql,
  upsertStockBalanceNonDestructiveSql,
} from './mysqlDomainWrites';
import {
  assertWarehouseBelongsToBranch,
  buildServerVerifiedChequeRecord,
  CASHIER_MAX_CASH_OUT_WITHOUT_OVERRIDE,
  computeCanonicalPayloadHash,
  RedTeamSecurityError,
  validateAndBuildAuthoritativeReturn,
  validateAndSanitizeCashTx,
  validateGrnAgainstAuthoritativePo,
  validatePositiveAdjustmentUnitCost,
  validatePositiveMoneyAmount,
  validateSupplierAllocationsAgainstLiveInvoices,
  validateSupplierInvoiceAgainstPoGrn,
} from './returnAndPaymentSecurity';

export interface ErpRouteDependencies {
  app: express.Express;
  signingSecret: string;
  apiRateLimiter: express.RequestHandler;
  getMysqlConfig: (bodyConfig: any, opts?: { authRole?: string; isBootstrap?: boolean }) => any;
  resolveMysqlConfig?: (
    bodyConfig: any,
    opts?: { authRole?: string; isBootstrap?: boolean }
  ) => { allowed: boolean; config?: any; statusCode?: number; code?: string; error?: string };
  resolvePersistedBackend?: () => 'mysql' | 'firestore' | null;
  isPrivateOrRestrictedHost: (host: string, port: number) => string | null;
  validateMysqlDestination?: (
    host: string,
    port: number,
    opts?: { allowPrivateServerHost?: boolean }
  ) => Promise<{ allowed: boolean; pinnedIp?: string; originalHost?: string; port?: number; error?: string; code?: string }>;
  formatMySqlError: (err: any, config: any) => string;
  createConnection?: (config: any) => Promise<mysql.Connection>;
  firestoreAdmin?: {
    db: FirestoreAdminLike;
    auth?: FirebaseAdminAuthLike;
  };
}

function roundMoney(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

function roundQty(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 10000) / 10000;
}

function createEmptyDelta(): ErpMutationDelta {
  return {
    newBalances: [],
    newMovements: [],
    newCostSnapshots: [],
    newJournalEntries: [],
    newJournalLines: [],
    newAuditEvents: [],
  };
}

function mergeBalanceIntoDelta(delta: ErpMutationDelta, bal: StockBalance) {
  const idx = delta.newBalances.findIndex((b) => b.id === bal.id);
  if (idx >= 0) {
    delta.newBalances[idx] = bal;
  } else {
    delta.newBalances.push(bal);
  }
}

async function safeSelectTable(
  conn: mysql.Connection,
  table: string,
  options?: { allowMissing?: boolean }
): Promise<any[]> {
  try {
    const [rows]: any = await conn.query(`SELECT * FROM \`${table}\``);
    return Array.isArray(rows)
      ? rows.map((row: any) => {
          const copy = { ...row };
          for (const k of Object.keys(copy)) {
            if (typeof copy[k] === 'string' && (copy[k].startsWith('{') || copy[k].startsWith('['))) {
              try {
                copy[k] = JSON.parse(copy[k]);
              } catch {}
            }
          }
          return copy;
        })
      : [];
  } catch (err: any) {
    if (err?.code === 'ER_NO_SUCH_TABLE') {
      if (options?.allowMissing) return [];
      throw new RedTeamSecurityError(
        'SCHEMA_TABLE_MISSING',
        `SCHEMA_TABLE_MISSING: Required table "${table}" does not exist. Failing closed instead of returning empty data.`,
        503
      );
    }
    throw err;
  }
}

async function insertAuditEventSql(
  conn: mysql.Connection,
  event: AuditEvent
): Promise<AuditEvent> {
  try {
    await conn.query(
      'INSERT INTO `audit_events` (`id`, `timestamp`, `actorId`, `actorName`, `actorRole`, `branchId`, `action`, `targetEntity`, `targetId`, `previousValue`, `newValue`, `reason`, `approvedById`, `approvedByName`, `referenceTxId`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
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
    if (err?.code === 'ER_NO_SUCH_TABLE') {
      throw new RedTeamSecurityError(
        'AUDIT_UNAVAILABLE',
        'AUDIT_UNAVAILABLE: audit_events table is missing. Financial and inventory transactions fail closed without durable audit logging.',
        503
      );
    }
    throw err;
  }
  return event;
}

async function resolveBranchExistingAvgCostSql(
  conn: mysql.Connection,
  fabricId: string,
  variantId: string,
  branchId: string
): Promise<number | undefined> {
  const candidates = [
    `${fabricId}__${variantId}__${getDefaultWarehouseId(branchId, 'showroom')}`,
    `${fabricId}__${variantId}__${getDefaultWarehouseId(branchId, 'returns')}`,
    `${fabricId}__${variantId}__${getDefaultWarehouseId(branchId, 'back_store')}`,
  ];
  for (const id of candidates) {
    const [rows]: any = await conn.query(
      'SELECT avgUnitCost FROM `stock_balances` WHERE id = ? LIMIT 1 FOR UPDATE',
      [id]
    );
    if (rows?.[0] && Number.isFinite(Number(rows[0].avgUnitCost)) && Number(rows[0].avgUnitCost) > 0) {
      return Number(rows[0].avgUnitCost);
    }
  }
  const [fallbackRows]: any = await conn.query(
    'SELECT avgUnitCost FROM `stock_balances` WHERE fabricId = ? AND branchId = ? LIMIT 1 FOR UPDATE',
    [fabricId, branchId]
  );
  if (
    fallbackRows?.[0] &&
    Number.isFinite(Number(fallbackRows[0].avgUnitCost)) &&
    Number(fallbackRows[0].avgUnitCost) > 0
  ) {
    return Number(fallbackRows[0].avgUnitCost);
  }
  return undefined;
}

async function upsertUniqueChequeSql(
  conn: mysql.Connection,
  chequeRecord: Record<string, any> | undefined | null
): Promise<void> {
  if (!chequeRecord || !chequeRecord.id) return;
  await insertChequeStrictSql(conn, chequeRecord);
}

async function insertJournalAndLinesSql(
  conn: mysql.Connection,
  input: CreatePostedJournalInput
): Promise<{
  journalEntryId: string;
  totalDebit: number;
  totalCredit: number;
  entry: JournalEntry;
  lines: JournalLine[];
}> {
  const coa = buildDefaultChartOfAccounts();
  const postingDate = (input.postingDate || new Date().toISOString()).slice(0, 10);

  // Enforce closed fiscal period gate inside transaction with FOR UPDATE lock
  // so a concurrent period-close cannot commit between read and journal insert.
  try {
    const [fpRows]: any = await conn.query(
      'SELECT id, status, name, code FROM `fiscal_periods` WHERE ? BETWEEN startDate AND endDate LIMIT 1 FOR UPDATE',
      [postingDate]
    );
    const fp = fpRows?.[0];
    if (fp && fp.status === 'closed') {
      throw new Error(`FISCAL_PERIOD_CLOSED: Fiscal period "${fp.name || fp.code}" is closed.`);
    }
  } catch (err: any) {
    if (err?.code !== 'ER_NO_SUCH_TABLE') {
      throw err;
    }
  }

  const nonZeroLines = input.lines.filter(
    (l) => roundMoney(l.debit || 0) > 0 || roundMoney(l.credit || 0) > 0
  );
  const check = validateJournalBalance(
    nonZeroLines.map((l) => ({ debit: Number(l.debit || 0), credit: Number(l.credit || 0) }))
  );
  if (!check.balanced) {
    throw new Error(`UNBALANCED_JOURNAL: DR (${check.totalDebit}) != CR (${check.totalCredit})`);
  }

  const journalEntryId = `je_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const entryNumber = `JE-${postingDate.slice(0, 7).replace('-', '')}-${Math.floor(
    1000 + Math.random() * 9000
  )}`;
  const fiscalPeriodId = `fp_${postingDate.slice(0, 7)}`;
  const now = new Date().toISOString();

  const entry: JournalEntry = {
    id: journalEntryId,
    entryNumber,
    postingDate,
    fiscalPeriodId,
    locationId: input.locationId || 'loc_main',
    sourceModule: input.sourceModule,
    sourceDocumentId: input.sourceDocumentId,
    ...(input.sourceReference ? { sourceReference: input.sourceReference } : {}),
    description: input.description,
    status: 'posted',
    idempotencyKey: input.idempotencyKey,
    createdBy: input.createdBy,
    createdAt: now,
    totalDebit: check.totalDebit,
    totalCredit: check.totalCredit,
    linesCount: nonZeroLines.length,
  };

  await conn.query(
    'INSERT INTO `journal_entries` (`id`, `entryNumber`, `postingDate`, `fiscalPeriodId`, `locationId`, `sourceModule`, `sourceDocumentId`, `sourceReference`, `description`, `status`, `idempotencyKey`, `createdBy`, `createdAt`, `totalDebit`, `totalCredit`, `linesCount`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      entry.id,
      entry.entryNumber,
      entry.postingDate,
      entry.fiscalPeriodId,
      entry.locationId,
      entry.sourceModule,
      entry.sourceDocumentId,
      entry.sourceReference || null,
      entry.description,
      entry.status,
      entry.idempotencyKey,
      entry.createdBy,
      entry.createdAt,
      entry.totalDebit,
      entry.totalCredit,
      entry.linesCount,
    ]
  );

  const builtLines: JournalLine[] = [];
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
    const lineObj: JournalLine = {
      id: `jl_${journalEntryId}_${i + 1}`,
      journalEntryId,
      lineNumber: i + 1,
      accountId: acct.id,
      accountCode: acct.code,
      accountName: acct.name,
      debit: roundMoney(l.debit || 0),
      credit: roundMoney(l.credit || 0),
      locationId: l.locationId || input.locationId || 'loc_main',
      ...(l.partyType ? { partyType: l.partyType } : {}),
      ...(l.partyId ? { partyId: l.partyId } : {}),
      ...(l.taxRateCode ? { taxRateCode: l.taxRateCode } : {}),
      ...(l.memo ? { memo: l.memo } : {}),
    };
    await conn.query(
      'INSERT INTO `journal_lines` (`id`, `journalEntryId`, `lineNumber`, `accountId`, `accountCode`, `accountName`, `debit`, `credit`, `locationId`, `partyType`, `partyId`, `taxRateCode`, `memo`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        lineObj.id,
        lineObj.journalEntryId,
        lineObj.lineNumber,
        lineObj.accountId,
        lineObj.accountCode,
        lineObj.accountName,
        lineObj.debit,
        lineObj.credit,
        lineObj.locationId,
        lineObj.partyType || null,
        lineObj.partyId || null,
        lineObj.taxRateCode || null,
        lineObj.memo || null,
      ]
    );
    builtLines.push(lineObj);
  }

  return {
    journalEntryId,
    totalDebit: check.totalDebit,
    totalCredit: check.totalCredit,
    entry,
    lines: builtLines,
  };
}

async function mirrorFabricBranchStockSql(
  conn: mysql.Connection,
  fabricId: string,
  variantId: string,
  branchId: string,
  nextOnHandQty: number
): Promise<void> {
  try {
    const [fabRows]: any = await conn.query(
      'SELECT id, stockByLocation, variants FROM `fabrics` WHERE id = ? LIMIT 1 FOR UPDATE',
      [fabricId]
    );
    const fab = fabRows?.[0];
    if (!fab) return;
    const stockByLoc =
      typeof fab.stockByLocation === 'string'
        ? JSON.parse(fab.stockByLocation || '{}')
        : { ...(fab.stockByLocation || {}) };

    // Recompute branch sum across all warehouses for this fabric in stock_balances
    let branchSum = roundQty(nextOnHandQty);
    try {
      const [balRows]: any = await conn.query(
        'SELECT COALESCE(SUM(onHandQty), 0) AS totalQty FROM `stock_balances` WHERE fabricId = ? AND branchId = ?',
        [fabricId, branchId]
      );
      if (balRows?.[0]?.totalQty !== undefined) {
        branchSum = roundQty(Number(balRows[0].totalQty));
      }
    } catch {}
    stockByLoc[branchId] = branchSum;

    let nextVariants = fab.variants;
    if (variantId && variantId !== 'base' && fab.variants) {
      const parsedVars =
        typeof fab.variants === 'string' ? JSON.parse(fab.variants) : fab.variants;
      if (Array.isArray(parsedVars)) {
        nextVariants = JSON.stringify(
          parsedVars.map((v: any) =>
            v.id === variantId
              ? {
                  ...v,
                  stockByLocation: {
                    ...(v.stockByLocation || {}),
                    [branchId]: roundQty(nextOnHandQty),
                  },
                }
              : v
          )
        );
      }
    } else if (typeof nextVariants === 'object' && nextVariants !== null) {
      nextVariants = JSON.stringify(nextVariants);
    }

    await conn.query(
      'UPDATE `fabrics` SET `stockByLocation` = ?, `variants` = ? WHERE `id` = ?',
      [JSON.stringify(stockByLoc), nextVariants || null, fabricId]
    );
  } catch (err: any) {
    if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') {
      throw err;
    }
  }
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
    movementType: StockMovementType | string;
    referenceDocType: string;
    referenceDocId: string;
    referenceNumber?: string;
    reason?: string;
    actorId: string;
    actorName: string;
    idempotencyKey: string;
    lineIndex?: number;
    allowNegative?: boolean;
    allowUninitializedBalance?: boolean;
    deltaReserved?: number;
    deltaInTransit?: number;
  }
): Promise<{
  unitCostAtEvent: number;
  totalCostImpact: number;
  balanceAfter: number;
  balance: StockBalance;
  movement: StockMovement | null;
  costSnapshot?: InventoryCostSnapshot;
}> {
  const variantId = params.variantId || 'base';
  // Enforce authoritative warehouse -> branch ownership before touching stock_balances
  let warehouseRow: Record<string, any> | null = null;
  try {
    const [whRows]: any = await conn.query(
      'SELECT * FROM `warehouse_locations` WHERE `id` = ? LIMIT 1',
      [params.warehouseLocationId]
    );
    warehouseRow = whRows?.[0] || null;
  } catch (whErr: any) {
    if (whErr?.code !== 'ER_NO_SUCH_TABLE') throw whErr;
  }
  assertWarehouseBelongsToBranch({
    warehouseLocationId: params.warehouseLocationId,
    branchId: params.branchId,
    warehouseRow,
  });

  const balanceId = `${params.fabricId}__${variantId}__${params.warehouseLocationId}`;
  const [rows]: any = await conn.query(
    'SELECT * FROM `stock_balances` WHERE id = ? LIMIT 1 FOR UPDATE',
    [balanceId]
  );
  const existingRow = rows?.[0] || null;
  if (existingRow?.branchId && String(existingRow.branchId) !== String(params.branchId)) {
    throw new RedTeamSecurityError(
      'WAREHOUSE_BRANCH_MISMATCH',
      `Stock balance "${balanceId}" belongs to branch "${existingRow.branchId}", not "${params.branchId}".`,
      403
    );
  }

  if (!existingRow && params.deltaQty < 0 && !params.allowUninitializedBalance) {
    throw new Error(
      `MISSING_STOCK_BALANCE: Stock balance not initialized for ${params.fabricId} (${variantId}) at ${params.warehouseLocationId}. Run ERP opening backfill or GRN first.`
    );
  }

  const isOpeningOrMigration =
    params.movementType === 'opening_stock' ||
    params.referenceDocType === 'erp_migration' ||
    params.referenceDocType === 'opening_backfill' ||
    params.referenceDocType === 'initial_stock_seeding';
  const hasExplicitIncomingCost =
    params.unitCostIncoming !== undefined &&
    Number.isFinite(Number(params.unitCostIncoming)) &&
    Number(params.unitCostIncoming) >= 0;
  const hasExplicitPositiveIncomingCost =
    params.unitCostIncoming !== undefined &&
    Number.isFinite(Number(params.unitCostIncoming)) &&
    Number(params.unitCostIncoming) > 0;

  if (!existingRow && !hasExplicitIncomingCost && !isOpeningOrMigration) {
    throw new Error(
      `MISSING_COST_DATA: Authoritative inventory cost is unavailable for ${params.fabricId} (${variantId}) at ${params.warehouseLocationId}.`
    );
  }

  const isNormalCostedMovement =
    params.movementType === 'sale' ||
    params.movementType === 'return' ||
    params.movementType === 'transfer_out' ||
    params.movementType === 'transfer_in' ||
    params.movementType === 'stock_adjustment' ||
    params.movementType === 'damage' ||
    params.movementType === 'tailoring_consumption';

  if (isNormalCostedMovement && !isOpeningOrMigration) {
    const existingPositiveAvg = Boolean(existingRow && Number(existingRow.avgUnitCost || 0) > 0);
    if (params.deltaQty < 0 && !existingPositiveAvg) {
      throw new Error(
        `MISSING_COST_DATA: Authoritative inventory cost is unavailable (avgUnitCost <= 0) for ${params.fabricId} (${variantId}) at ${params.warehouseLocationId}.`
      );
    }
    if (params.deltaQty > 0 && !hasExplicitPositiveIncomingCost && !existingPositiveAvg) {
      throw new Error(
        `MISSING_COST_DATA: Authoritative incoming unit cost (> 0) is unavailable for ${params.movementType} on ${params.fabricId} (${variantId}) at ${params.warehouseLocationId}.`
      );
    }
  }

  const now = new Date().toISOString();
  const seededCost = hasExplicitIncomingCost ? Math.max(0, Number(params.unitCostIncoming)) : 0;
  const existing = existingRow || {
    id: balanceId,
    fabricId: params.fabricId,
    variantId,
    branchId: params.branchId,
    warehouseLocationId: params.warehouseLocationId,
    onHandQty: 0,
    reservedQty: 0,
    inTransitQty: 0,
    availableQty: 0,
    avgUnitCost: seededCost,
    totalValuation: 0,
    updatedAt: now,
  };

  const prevOnHand = roundQty(Number(existing.onHandQty || 0));
  const prevReserved = roundQty(Number(existing.reservedQty || 0));
  const prevInTransit = roundQty(Number(existing.inTransitQty || 0));
  // Strict: when balance row exists, NEVER substitute incoming/fallback cost
  const prevAvg = existingRow
    ? Math.max(0, Number(existingRow.avgUnitCost ?? 0))
    : seededCost;

  if (!params.allowNegative && params.deltaQty < 0) {
    const available = roundQty(prevOnHand - prevReserved);
    if (available + params.deltaQty < -0.0001) {
      throw new Error(
        `INSUFFICIENT_AVAILABLE_STOCK: SKU ${params.fabricId} has ${available.toFixed(2)} available at ${params.warehouseLocationId}, requested ${Math.abs(params.deltaQty)}.`
      );
    }
  }

  const deltaInTransit = roundQty(Number(params.deltaInTransit || 0));
  if (deltaInTransit < 0 && prevInTransit + deltaInTransit < -0.0001) {
    throw new Error(
      `INSUFFICIENT_IN_TRANSIT: SKU ${params.fabricId} has ${prevInTransit.toFixed(2)} in transit at ${params.warehouseLocationId}, attempted to clear ${Math.abs(deltaInTransit)}.`
    );
  }

  // Signed balance when allowNegative is true (no silent clamp to 0)
  const nextOnHand = roundQty(prevOnHand + params.deltaQty);
  const nextReserved = Math.max(0, roundQty(prevReserved + Number(params.deltaReserved || 0)));
  const nextInTransit = Math.max(0, roundQty(prevInTransit + deltaInTransit));
  const nextAvailable = roundQty(Math.max(0, nextOnHand - nextReserved));

  let unitCostAtEvent = prevAvg;
  let nextAvgCost = prevAvg;

  if (params.deltaQty > 0 && params.unitCostIncoming !== undefined) {
    unitCostAtEvent = Math.max(0, Number(params.unitCostIncoming));
    const totalQty = prevOnHand + params.deltaQty;
    if (prevOnHand > 0 && totalQty > 0) {
      nextAvgCost = roundQty(
        (prevOnHand * prevAvg + params.deltaQty * unitCostAtEvent) / totalQty
      );
    } else {
      nextAvgCost = unitCostAtEvent;
    }
  }

  const totalCostImpact = roundMoney(Math.abs(params.deltaQty) * unitCostAtEvent);
  const nextValuation = roundMoney(Math.max(0, nextOnHand) * nextAvgCost);

  const balance: StockBalance = {
    id: balanceId,
    fabricId: params.fabricId,
    variantId,
    branchId: params.branchId,
    warehouseLocationId: params.warehouseLocationId,
    onHandQty: nextOnHand,
    reservedQty: nextReserved,
    inTransitQty: nextInTransit,
    availableQty: nextAvailable,
    avgUnitCost: nextAvgCost,
    totalValuation: nextValuation,
    updatedAt: now,
  };

  await upsertStockBalanceNonDestructiveSql(conn, balance, Boolean(existingRow));

  let movement: StockMovement | null = null;
  let costSnapshot: InventoryCostSnapshot | undefined;

  if (Math.abs(params.deltaQty) > 0.00001) {
    const movId = `mov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const movNum = `MOV-${Date.now().toString().slice(-6)}-${Math.random()
      .toString(36)
      .slice(2, 5)
      .toUpperCase()}`;
    const lineSuffix = params.lineIndex !== undefined ? `__l${params.lineIndex}` : '';
    const movIdemKey = `${params.idempotencyKey}__${params.fabricId}__${variantId}${lineSuffix}`;
    const signedCostImpact = roundMoney(params.deltaQty * unitCostAtEvent);

    movement = {
      id: movId,
      movementNumber: movNum,
      timestamp: now,
      fabricId: params.fabricId,
      variantId,
      branchId: params.branchId,
      ...(params.deltaQty < 0 ? { fromWarehouseLocationId: params.warehouseLocationId } : {}),
      ...(params.deltaQty > 0 ? { toWarehouseLocationId: params.warehouseLocationId } : {}),
      deltaQty: roundQty(params.deltaQty),
      balanceAfter: nextOnHand,
      movementType: params.movementType as StockMovementType,
      unitCostAtEvent,
      totalCostImpact: signedCostImpact,
      referenceDocType: params.referenceDocType,
      referenceDocId: params.referenceDocId,
      ...(params.referenceNumber ? { referenceNumber: params.referenceNumber } : {}),
      ...(params.reason ? { reason: params.reason } : {}),
      actorId: params.actorId,
      actorName: params.actorName,
      idempotencyKey: movIdemKey,
    };

    await conn.query(
      'INSERT INTO `stock_movements` (`id`, `movementNumber`, `timestamp`, `fabricId`, `variantId`, `branchId`, `fromWarehouseLocationId`, `toWarehouseLocationId`, `deltaQty`, `balanceAfter`, `movementType`, `unitCostAtEvent`, `totalCostImpact`, `referenceDocType`, `referenceDocId`, `referenceNumber`, `reason`, `actorId`, `actorName`, `idempotencyKey`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        movement.id,
        movement.movementNumber,
        movement.timestamp,
        movement.fabricId,
        movement.variantId,
        movement.branchId,
        movement.fromWarehouseLocationId || null,
        movement.toWarehouseLocationId || null,
        movement.deltaQty,
        movement.balanceAfter,
        movement.movementType,
        movement.unitCostAtEvent,
        movement.totalCostImpact,
        movement.referenceDocType,
        movement.referenceDocId,
        movement.referenceNumber || null,
        movement.reason || null,
        movement.actorId,
        movement.actorName,
        movement.idempotencyKey,
      ]
    );

    if (Math.abs(nextAvgCost - prevAvg) > 0.001 || params.movementType === 'opening_stock') {
      costSnapshot = {
        id: `csnap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: now,
        fabricId: params.fabricId,
        variantId,
        branchId: params.branchId,
        previousAvgCost: prevAvg,
        newAvgCost: nextAvgCost,
        onHandAfter: nextOnHand,
        triggerMovementId: movement.id,
      };
      try {
        await conn.query(
          'INSERT INTO `inventory_cost_snapshots` (`id`, `timestamp`, `fabricId`, `variantId`, `branchId`, `previousAvgCost`, `newAvgCost`, `onHandAfter`, `triggerMovementId`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            costSnapshot.id,
            costSnapshot.timestamp,
            costSnapshot.fabricId,
            costSnapshot.variantId,
            costSnapshot.branchId,
            costSnapshot.previousAvgCost,
            costSnapshot.newAvgCost,
            costSnapshot.onHandAfter,
            costSnapshot.triggerMovementId,
          ]
        );
      } catch (err: any) {
        if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
      }
    }

    await mirrorFabricBranchStockSql(conn, params.fabricId, variantId, params.branchId, nextOnHand);
  }

  return {
    unitCostAtEvent,
    totalCostImpact,
    balanceAfter: nextOnHand,
    balance,
    movement,
    costSnapshot,
  };
}

async function resolveStoreAllowsNegativeStock(conn: mysql.Connection): Promise<boolean> {
  try {
    const [rows]: any = await conn.query('SELECT featureModules FROM `store_settings` LIMIT 1');
    const raw = rows?.[0]?.featureModules;
    if (!raw) return false;
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return parsed?.negativeStockAllowed === true;
  } catch {
    return false;
  }
}

export function registerErpServerRoutes(deps: ErpRouteDependencies): void {
  const {
    app,
    signingSecret,
    apiRateLimiter,
    getMysqlConfig,
    isPrivateOrRestrictedHost,
    formatMySqlError,
    createConnection,
    firestoreAdmin,
  } = deps;

  function resolveAuthoritativeProvider(
    req: express.Request,
    res: express.Response
  ): 'firestore' | 'mysql' | null {
    if (isProductionNodeEnv() && (!signingSecret || signingSecret.length < 32)) {
      res.status(503).json({
        success: false,
        code: 'PRODUCTION_CONFIG_ERROR',
        error: 'Server SESSION_SECRET is not safely configured for production.',
      });
      return null;
    }

    const rawExplicit =
      req.body?.config?.activeProvider ??
      (typeof req.query?.provider === 'string' ? req.query.provider : undefined);
    const explicit =
      typeof rawExplicit === 'string' && rawExplicit.trim().length > 0
        ? rawExplicit.trim().toLowerCase()
        : undefined;

    if (explicit !== undefined && explicit !== 'firestore' && explicit !== 'mysql') {
      res.status(400).json({
        success: false,
        code: 'UNSUPPORTED_AUTHORITATIVE_PROVIDER',
        error: `Database provider "${explicit}" cannot run live authoritative ERP transactions. Select either "mysql" or "firestore" exclusively.`,
      });
      return null;
    }

    const lock = resolveAuthoritativeBackendConstraint();
    if (lock.error) {
      res.status(503).json({
        success: false,
        code: 'PRODUCTION_CONFIG_ERROR',
        error: lock.error,
      });
      return null;
    }
    if (lock.backend) {
      if (explicit && explicit !== lock.backend) {
        res.status(409).json({
          success: false,
          code: 'AUTHORITATIVE_BACKEND_MISMATCH',
          error: `Server authoritative backend is locked to "${lock.backend}". Requests targeting "${explicit}" are rejected to guarantee mutual exclusivity.`,
        });
        return null;
      }
      return lock.backend;
    }

    const persistedBackend = deps.resolvePersistedBackend?.() || null;
    if (persistedBackend) {
      if (explicit && explicit !== persistedBackend) {
        res.status(409).json({
          success: false,
          code: 'AUTHORITATIVE_BACKEND_MISMATCH',
          error: `Server authoritative backend is set to "${persistedBackend}". Requests targeting "${explicit}" are rejected to enforce single-database authority.`,
        });
        return null;
      }
      return persistedBackend;
    }

    if (explicit === 'firestore') return 'firestore';
    if (explicit === 'mysql') return 'mysql';
    if (firestoreAdmin) return 'firestore';
    if (createConnection) return 'mysql';
    return 'firestore';
  }

  function getFirestoreDb(): FirestoreAdminLike {
    return firestoreAdmin?.db || (getAdminFirestore() as unknown as FirestoreAdminLike);
  }

  function getFirebaseAuth(): FirebaseAdminAuthLike {
    return firestoreAdmin?.auth || (getAdminAuth() as unknown as FirebaseAdminAuthLike);
  }

  function resolveEffectiveMysqlConfig(
    req: express.Request,
    res: express.Response,
    authRole?: string
  ): any | null {
    if (deps.resolveMysqlConfig) {
      const resolved = deps.resolveMysqlConfig(req.body?.config, { authRole });
      if (!resolved.allowed || !resolved.config) {
        res.status(resolved.statusCode || 403).json({
          success: false,
          code: resolved.code || 'CLIENT_MYSQL_CONFIG_FORBIDDEN',
          error: resolved.error || 'MySQL configuration rejected by server security policy.',
        });
        return null;
      }
      return resolved.config;
    }
    try {
      return getMysqlConfig(req.body?.config, { authRole });
    } catch (err: any) {
      res.status(err?.statusCode || 403).json({
        success: false,
        code: err?.code || 'CLIENT_MYSQL_CONFIG_FORBIDDEN',
        error: err?.message || 'MySQL configuration rejected by server security policy.',
      });
      return null;
    }
  }

  async function openMySqlConnection(config: any): Promise<mysql.Connection> {
    if (createConnection) {
      return createConnection(config);
    }
    if (deps.validateMysqlDestination) {
      const allowPriv =
        config?.source === 'server_env' && process.env.MYSQL_ALLOW_PRIVATE_SERVER_HOST === 'true';
      const dest = await deps.validateMysqlDestination(config.host, Number(config.port || 3306), {
        allowPrivateServerHost: allowPriv,
      });
      if (!dest.allowed || !dest.pinnedIp) {
        const err = new Error(dest.error || 'Blocked MySQL host.') as Error & { code: string };
        err.code = dest.code || 'SSRF_BLOCKED';
        throw err;
      }
      const originalHost = dest.originalHost || config.host;
      return mysql.createConnection({
        ...config,
        host: dest.pinnedIp,
        ...(config.ssl && originalHost !== dest.pinnedIp
          ? { ssl: { ...config.ssl, servername: originalHost } }
          : {}),
        connectTimeout: 6000,
      });
    }
    return mysql.createConnection({
      ...config,
      connectTimeout: 6000,
    });
  }

  function extractIdentityAndOverride(
    req: express.Request,
    res: express.Response
  ): {
    session: ErpSessionUser;
    rawOverrideToken?: string;
  } | null {
    const session = extractErpSessionFromRequest(req, signingSecret);
    if (!session) {
      res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'Verified ERP staff session required.',
      });
      return null;
    }
    const rawOverrideToken = String(
      req.headers['x-erp-override'] || req.body?.overrideToken || ''
    ).trim();
    return {
      session,
      ...(rawOverrideToken ? { rawOverrideToken } : {}),
    };
  }

  function verifyLiveAuthorization(
    res: express.Response,
    liveSession: ErpSessionUser,
    action: SensitiveActionType | undefined,
    branchId: string,
    rawOverrideToken?: string
  ): { overrideToken?: string; overrideAction?: SensitiveActionType } | null {
    const assignedBranch =
      typeof liveSession.assignedLocationId === 'string'
        ? liveSession.assignedLocationId.trim()
        : '';
    if (liveSession.role !== 'super_admin' && !assignedBranch) {
      res.status(403).json({
        success: false,
        code: 'BRANCH_SCOPE_DENIED',
        error: `Staff (${liveSession.role}) has no assigned branch scope; missing branch assignment never grants access.`,
      });
      return null;
    }
    if (branchId && !userHasBranchAccess(liveSession, branchId)) {
      res.status(403).json({
        success: false,
        code: 'BRANCH_SCOPE_DENIED',
        error: `User is assigned to branch "${assignedBranch}" and cannot mutate branch "${branchId}".`,
      });
      return null;
    }

    if (action && !rolePermitsAction(liveSession.role, action)) {
      if (!rawOverrideToken) {
        res.status(403).json({
          success: false,
          code: 'OVERRIDE_REQUIRED',
          error: `Role "${liveSession.role}" requires Manager/Admin override authorization for "${action}".`,
        });
        return null;
      }
      const claims = verifyErpToken<ErpOverrideClaims>(rawOverrideToken, signingSecret);
      if (!claims || !claims.overrideId) {
        res.status(403).json({
          success: false,
          code: 'INVALID_OVERRIDE',
          error: 'Invalid or expired manager override token.',
        });
        return null;
      }
      return { overrideToken: rawOverrideToken, overrideAction: action };
    }

    return rawOverrideToken ? { overrideToken: rawOverrideToken, overrideAction: action } : {};
  }

  // -------------------------------------------------------------
  // 1. Server-Verified Credential Login & Single-Use Override Tokens
  // -------------------------------------------------------------
  app.post('/api/auth/login', apiRateLimiter, async (req, res) => {
    const { username, password, pin, firebaseIdToken, config: userConfig } = req.body || {};
    if (!username || (!password && !pin)) {
      return res
        .status(400)
        .json({ success: false, error: 'Username and password or PIN are required.' });
    }

    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    if (provider === 'mysql') {
      const cfg = resolveEffectiveMysqlConfig(req, res);
      if (!cfg) return;
      if (
        (userConfig?.activeProvider === 'mysql' || createConnection) &&
        cfg.host &&
        !isPrivateOrRestrictedHost(cfg.host, Number(cfg.port || 3306))
      ) {
        let conn: mysql.Connection | null = null;
        try {
          conn = await openMySqlConnection(cfg);
          const result = await verifyMySqlStaffCredential({
            conn,
            usernameOrId: String(username),
            password,
            pin,
          });
          await conn.end();
          conn = null;
          if (!result.ok || !result.user) {
            return res
              .status(401)
              .json({ success: false, error: result.error || 'Authentication failed.' });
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
        error: 'MySQL credential login endpoint requires valid MySQL database configuration.',
      });
    }

    try {
      const fsDb = getFirestoreDb();
      const result = await verifyFirestoreStaffCredential({
        db: fsDb,
        usernameOrId: String(username),
        password,
        pin,
      });
      if (!result.ok || !result.user) {
        return res
          .status(401)
          .json({ success: false, error: result.error || 'Authentication failed.' });
      }
      let terminalSessionSynced = false;
      if (firebaseIdToken && typeof firebaseIdToken === 'string') {
        const syncRes = await syncFirestoreTerminalSessionDoc({
          db: fsDb,
          adminAuth: getFirebaseAuth(),
          firebaseIdToken,
          user: result.user,
        });
        terminalSessionSynced = syncRes.synced;
      }
      const token = issueSessionTokenForUser(result.user, signingSecret);
      setSessionCookie(res, token);
      return res.json({ success: true, token, user: result.user, terminalSessionSynced });
    } catch (err: any) {
      if (isFirestoreAdminPermissionError(err)) {
        return res.status(503).json({
          success: false,
          code: 'FIRESTORE_ADMIN_IAM_REQUIRED',
          error:
            'Backend Firestore access requires Cloud IAM permission (roles/datastore.user) on the runtime service account.',
        });
      }
      return res.status(500).json({
        success: false,
        error: sanitizeServerErrorMessage(err, 'Firestore login verification failed.'),
      });
    }
  });

  app.post('/api/auth/verify-override', apiRateLimiter, async (req, res) => {
    const { staffIdOrUsername, pin, password, action, branchId, config: userConfig } =
      req.body || {};
    if (!staffIdOrUsername || (!pin && !password) || !action) {
      return res.status(400).json({
        success: false,
        error: 'Approver credentials, PIN/password, and action are required.',
      });
    }

    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    if (provider === 'mysql') {
      const cfg = resolveEffectiveMysqlConfig(req, res);
      if (!cfg) return;
      if (
        (userConfig?.activeProvider === 'mysql' || createConnection) &&
        cfg.host &&
        !isPrivateOrRestrictedHost(cfg.host, Number(cfg.port || 3306))
      ) {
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
            return res.status(401).json({
              success: false,
              error: resAuth.error || 'Approver verification failed.',
            });
          }
          if (!rolePermitsAction(resAuth.user.role, action as SensitiveActionType)) {
            return res.status(403).json({
              success: false,
              error: `Approver "${resAuth.user.name}" (${resAuth.user.role}) is not authorized for "${action}".`,
            });
          }
          if (
            branchId &&
            branchId !== 'all' &&
            !userHasBranchAccess(
              {
                staffId: resAuth.user.id,
                username: resAuth.user.username,
                role: resAuth.user.role,
                assignedLocationId: resAuth.user.assignedLocationId,
                iat: 0,
                exp: 0,
              },
              String(branchId)
            )
          ) {
            return res.status(403).json({
              success: false,
              error: `Approver "${resAuth.user.name}" lacks authority for branch "${branchId}".`,
            });
          }
          const overrideToken = issueOverrideToken(
            resAuth.user,
            action,
            branchId || '',
            signingSecret,
            {
              ...(req.body?.requestedByStaffId ? { requestedByStaffId: String(req.body.requestedByStaffId) } : {}),
              ...(req.body?.targetId ? { targetId: String(req.body.targetId) } : {}),
              ...(req.body?.maxAmount !== undefined ? { maxAmount: Number(req.body.maxAmount) } : {}),
            }
          );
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
      return res
        .status(400)
        .json({ success: false, error: 'Override verification requires active MySQL connection.' });
    }

    try {
      const fsDb = getFirestoreDb();
      const resAuth = await verifyFirestoreStaffCredential({
        db: fsDb,
        usernameOrId: String(staffIdOrUsername),
        password,
        pin,
      });
      if (!resAuth.ok || !resAuth.user) {
        return res.status(401).json({
          success: false,
          error: resAuth.error || 'Approver verification failed.',
        });
      }
      if (!rolePermitsAction(resAuth.user.role, action as SensitiveActionType)) {
        return res.status(403).json({
          success: false,
          error: `Approver "${resAuth.user.name}" (${resAuth.user.role}) is not authorized for "${action}".`,
        });
      }
      if (
        branchId &&
        branchId !== 'all' &&
        !userHasBranchAccess(
          {
            staffId: resAuth.user.id,
            username: resAuth.user.username,
            role: resAuth.user.role,
            assignedLocationId: resAuth.user.assignedLocationId,
            iat: 0,
            exp: 0,
          },
          String(branchId)
        )
      ) {
        return res.status(403).json({
          success: false,
          error: `Approver "${resAuth.user.name}" lacks authority for branch "${branchId}".`,
        });
      }
      const overrideToken = issueOverrideToken(
        resAuth.user,
        action,
        branchId || '',
        signingSecret,
        {
          ...(req.body?.requestedByStaffId ? { requestedByStaffId: String(req.body.requestedByStaffId) } : {}),
          ...(req.body?.targetId ? { targetId: String(req.body.targetId) } : {}),
          ...(req.body?.maxAmount !== undefined ? { maxAmount: Number(req.body.maxAmount) } : {}),
        }
      );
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
      if (isFirestoreAdminPermissionError(err)) {
        return res.status(503).json({
          success: false,
          code: 'FIRESTORE_ADMIN_IAM_REQUIRED',
          error: 'Backend Firestore access requires Cloud IAM permission (roles/datastore.user).',
        });
      }
      return res.status(500).json({
        success: false,
        error: sanitizeServerErrorMessage(err, 'Firestore override verification failed.'),
      });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    clearSessionCookie(res);
    const session = extractErpSessionFromRequest(req, signingSecret);
    if (!session?.staffId) {
      return res.json({ success: true, sessionRevoked: false });
    }

    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    if (provider === 'firestore') {
      try {
        const fsDb = getFirestoreDb();
        const rev = await revokeFirestoreStaffSessions(fsDb, session.staffId);
        return res.json({ success: true, sessionRevoked: rev.revoked });
      } catch {
        return res.json({ success: true, sessionRevoked: false });
      }
    }

    const cfg = resolveEffectiveMysqlConfig(req, res, session.role);
    if (!cfg) return;
    if (cfg?.host && (!isPrivateOrRestrictedHost(cfg.host, Number(cfg.port || 3306)) || createConnection)) {
      let conn: mysql.Connection | null = null;
      try {
        conn = await openMySqlConnection(cfg);
        const rev = await revokeMySqlStaffSessions(conn, session.staffId);
        await conn.end();
        conn = null;
        return res.json({ success: true, sessionRevoked: rev.revoked });
      } catch {
        if (conn) try { await conn.end(); } catch {}
      }
    }
    return res.json({ success: true, sessionRevoked: false });
  });

  app.get('/api/auth/session', async (req, res) => {
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    const session = extractErpSessionFromRequest(req, signingSecret);
    if (!session) {
      return res.status(401).json({ authenticated: false });
    }
    if (provider === 'firestore') {
      try {
        const fsDb = getFirestoreDb();
        const liveStaff = await resolveFirestoreLiveStaff(fsDb, session.staffId);
        if (!liveStaff) {
          return res.status(403).json({ authenticated: false, code: 'ACCOUNT_INVALID_OR_DEACTIVATED' });
        }
        if (Number(session.sessionVersion ?? 1) !== liveStaff.sessionVersion) {
          return res.status(401).json({ authenticated: false, code: 'SESSION_REVOKED' });
        }
        return res.json({
          authenticated: true,
          session: {
            ...session,
            role: liveStaff.role,
            assignedLocationId: liveStaff.assignedLocationId,
            sessionVersion: liveStaff.sessionVersion,
          },
        });
      } catch (err: any) {
        return res.status(503).json({
          authenticated: false,
          code: isFirestoreAdminPermissionError(err) ? 'FIRESTORE_ADMIN_IAM_REQUIRED' : 'AUTH_DB_UNAVAILABLE',
          error: sanitizeServerErrorMessage(err, 'Unable to verify staff session with Firestore.'),
        });
      }
    }
    const cfg = resolveEffectiveMysqlConfig(req, res, session.role);
    if (!cfg) return;
    if (cfg?.host && (!isPrivateOrRestrictedHost(cfg.host, Number(cfg.port || 3306)) || createConnection)) {
      let conn: mysql.Connection | null = null;
      try {
        conn = await openMySqlConnection(cfg);
        const liveCheck = await resolveMySqlLiveStaff(conn, session.staffId, session);
        await conn.end();
        conn = null;
        if (!liveCheck.ok || !liveCheck.user) {
          return res.status(liveCheck.statusCode || 401).json({
            authenticated: false,
            code: liveCheck.code || 'SESSION_REVOKED',
          });
        }
        return res.json({
          authenticated: true,
          session: {
            ...session,
            role: liveCheck.user.role,
            assignedLocationId: liveCheck.user.assignedLocationId,
            sessionVersion: liveCheck.user.sessionVersion,
          },
        });
      } catch (err: any) {
        if (conn) try { await conn.end(); } catch {}
        return res.status(503).json({
          authenticated: false,
          code: 'AUTH_DB_UNAVAILABLE',
          error: formatMySqlError(err, cfg),
        });
      }
    }
    return res.status(503).json({
      authenticated: false,
      code: 'AUTH_DB_UNAVAILABLE',
      error: 'MySQL session verification requires an accessible server-configured MySQL database.',
    });
  });

  async function runFirestoreErpTx(
    req: express.Request,
    res: express.Response,
    action: SensitiveActionType | undefined,
    branchId: string,
    fn: (args: {
      db: FirestoreAdminLike;
      session: ErpSessionUser;
      overrideToken?: string;
    }) => Promise<AdminErpTxResult>
  ) {
    const authCtx = extractIdentityAndOverride(req, res);
    if (!authCtx) return;

    try {
      const fsDb = getFirestoreDb();
      const liveStaff = await resolveFirestoreLiveStaff(fsDb, authCtx.session.staffId);
      if (!liveStaff) {
        return res.status(403).json({
          success: false,
          code: 'ACCOUNT_INVALID_OR_DEACTIVATED',
          error: 'Staff account no longer exists or has been deactivated.',
        });
      }
      if (Number(authCtx.session.sessionVersion ?? 1) !== liveStaff.sessionVersion) {
        return res.status(401).json({
          success: false,
          code: 'SESSION_REVOKED',
          error: 'Session has been invalidated due to a credential, role, branch, or security update. Please sign in again.',
        });
      }
      const liveSession: ErpSessionUser = {
        ...authCtx.session,
        staffId: liveStaff.id,
        username: liveStaff.username,
        name: liveStaff.name,
        role: liveStaff.role,
        assignedLocationId: liveStaff.assignedLocationId,
        sessionVersion: liveStaff.sessionVersion,
      };
      const authz = verifyLiveAuthorization(res, liveSession, action, branchId, authCtx.rawOverrideToken);
      if (!authz) return;

      const txRes = await fn({
        db: fsDb,
        session: liveSession,
        overrideToken: authz.overrideToken,
      });

      return res.json({
        ...txRes.extra,
        success: true,
        status: txRes.status,
        resultDocId: txRes.resultDocId,
      });
    } catch (err: any) {
      if (isFirestoreAdminPermissionError(err)) {
        return res.status(503).json({
          success: false,
          code: 'FIRESTORE_ADMIN_IAM_REQUIRED',
          error:
            'Backend Firestore access requires Cloud IAM permission (roles/datastore.user) on the runtime service account.',
        });
      }
      const message = String(err?.message || 'Transactional Firestore ERP operation failed');
      const isServiceUnavailable =
        err?.code === 14 ||
        err?.code === 10 ||
        err?.code === 4 ||
        message.startsWith('UNAVAILABLE') ||
        message.startsWith('ABORTED');
      if (isServiceUnavailable) {
        return res.status(503).json({
          success: false,
          code: 'FIRESTORE_UNAVAILABLE',
          error: message,
        });
      }
      if (err instanceof RedTeamSecurityError) {
        return res.status(err.statusCode).json({
          success: false,
          code: err.code,
          error: err.message,
        });
      }
      const status =
        message.startsWith('OVERRIDE_REQUIRED') ||
        message.startsWith('INVALID_OVERRIDE') ||
        message.startsWith('BRANCH_SCOPE_DENIED') ||
        message.startsWith('WAREHOUSE_BRANCH_MISMATCH') ||
        message.startsWith('COST_OVERRIDE_REQUIRED') ||
        message.startsWith('CASHIER_CASHOUT_OVERRIDE_REQUIRED') ||
        message.startsWith('PO_SUPPLIER_MISMATCH') ||
        message.startsWith('PO_BRANCH_MISMATCH') ||
        message.startsWith('GRN_SUPPLIER_MISMATCH') ||
        message.startsWith('GRN_BRANCH_MISMATCH') ||
        message.startsWith('JOURNAL_BRANCH_DENIED') ||
        message.startsWith('RBAC_FORBIDDEN') ||
        message.startsWith('CUSTOMER_MISMATCH') ||
        message.startsWith('INVOICE_OWNERSHIP_DENIED')
          ? 403
          : message.startsWith('IDEMPOTENCY_UNAVAILABLE')
          ? 503
          : message.startsWith('CHEQUE_NOT_FOUND') ||
            message.startsWith('ORIGINAL_SALE_NOT_FOUND') ||
            message.startsWith('BANK_ACCOUNT_NOT_FOUND') ||
            message.startsWith('PO_NOT_FOUND') ||
            message.startsWith('GRN_NOT_FOUND') ||
            message.startsWith('TAILORING_ORDER_NOT_FOUND')
          ? 404
          : message.startsWith('INSUFFICIENT_') ||
            message.startsWith('UNBALANCED_') ||
            message.startsWith('ALREADY_') ||
            message.startsWith('DUPLICATE_') ||
            message.startsWith('CREDIT_LIMIT_') ||
            message.startsWith('OVER_RECEIPT_') ||
            message.startsWith('GRN_EXCEEDS_PO') ||
            message.startsWith('PO_CANCELLED') ||
            message.startsWith('SALE_HAS_RETURNS') ||
            message.startsWith('TAILORING_ALREADY_CONSUMED') ||
            message.startsWith('MISSING_STOCK_BALANCE') ||
            message.startsWith('MISSING_COST_DATA') ||
            message.startsWith('VARIANCE_HOLD') ||
            message.startsWith('IDEMPOTENCY_') ||
            message.startsWith('SALE_NOT_RETURNABLE') ||
            message.startsWith('SALE_ALREADY_FULLY_RETURNED') ||
            message.startsWith('RETURN_QTY_EXCEEDED') ||
            message.startsWith('INVALID_CHEQUE_TRANSITION') ||
            message.startsWith('SHIFT_CLOSED') ||
            message.startsWith('FISCAL_PERIOD_')
          ? 409
          : 400;
      const codeMatch = message.match(/^([A-Z0-9_]+):/);
      return res.status(status).json({
        success: false,
        error: sanitizeServerErrorMessage(err, 'Transactional Firestore ERP operation failed'),
        ...(codeMatch ? { code: codeMatch[1] } : {}),
      });
    }
  }

  // -------------------------------------------------------------
  // 2. Transactional ACID ERP Endpoints (Atomic Idempotency Lock)
  // -------------------------------------------------------------
  async function runMySqlErpTx(
    req: express.Request,
    res: express.Response,
    action: SensitiveActionType | undefined,
    branchId: string,
    idempotencyKey: string,
    operationType: string,
    work: (
      conn: mysql.Connection,
      session: ErpSessionUser,
      overrideClaims?: ErpOverrideClaims
    ) => Promise<{ docId: string; extra?: Record<string, any> }>
  ) {
    const authCtx = extractIdentityAndOverride(req, res);
    if (!authCtx) return;

    const { session: tokenSession, rawOverrideToken } = authCtx;
    const cfg = resolveEffectiveMysqlConfig(req, res, tokenSession.role);
    if (!cfg) return;

    const firewallViolation = isPrivateOrRestrictedHost(cfg.host, Number(cfg.port || 3306));
    if (firewallViolation) {
      return res.status(400).json({ success: false, error: firewallViolation });
    }

    let conn: mysql.Connection | null = null;
    try {
      conn = await openMySqlConnection(cfg);

      // Authoritative live staff re-resolution from MySQL before EVERY ERP transaction:
      // Signed token proves identity only; live role, branch, active state, and sessionVersion come from MySQL.
      const liveCheck = await resolveMySqlLiveStaff(conn, tokenSession.staffId, tokenSession);
      if (!liveCheck.ok || !liveCheck.user) {
        await conn.end();
        conn = null;
        return res.status(liveCheck.statusCode || 403).json({
          success: false,
          code: liveCheck.code || 'ACCOUNT_INVALID_OR_DEACTIVATED',
          error: liveCheck.error || 'Staff account invalid, disabled, or session revoked.',
        });
      }

      const session: ErpSessionUser = {
        ...tokenSession,
        staffId: liveCheck.user.id,
        username: liveCheck.user.username,
        name: liveCheck.user.name,
        role: liveCheck.user.role,
        assignedLocationId: liveCheck.user.assignedLocationId,
        sessionVersion: liveCheck.user.sessionVersion,
      };

      const authz = verifyLiveAuthorization(res, session, action, branchId, rawOverrideToken);
      if (!authz) {
        await conn.end();
        conn = null;
        return;
      }
      const { overrideToken, overrideAction } = authz;

      const MAX_DEADLOCK_ATTEMPTS = 3;
      for (let attempt = 1; attempt <= MAX_DEADLOCK_ATTEMPTS; attempt += 1) {
        try {
          await conn.beginTransaction();

          // Consume single-use override token inside the ACID SQL transaction whenever provided
          let overrideClaims: ErpOverrideClaims | undefined;
          if (overrideToken && overrideAction) {
            const reqTargetId =
              req.body?.sale?.id ||
              req.body?.returnRecord?.originalSaleId ||
              req.body?.returnRecord?.id ||
              req.body?.cashTx?.id ||
              req.body?.cheque?.id ||
              req.body?.targetId ||
              req.body?.paymentId ||
              req.body?.txId;
            const reqAmt =
              req.body?.amount ??
              req.body?.sale?.grandTotal ??
              req.body?.returnRecord?.totalRefundValue ??
              req.body?.cashTx?.amount;
            const ovrCheck = await consumeOverrideTokenPersistent(
              conn,
              overrideToken,
              overrideAction,
              branchId || session.assignedLocationId,
              signingSecret,
              {
                requestingStaffId: session.staffId,
                ...(reqTargetId ? { targetId: String(reqTargetId) } : {}),
                ...(reqAmt !== undefined && Number.isFinite(Number(reqAmt))
                  ? { amount: Number(reqAmt) }
                  : {}),
              }
            );
            if (!ovrCheck.valid || !ovrCheck.claims) {
              await conn.rollback();
              await conn.end();
              conn = null;
              return res.status(403).json({
                success: false,
                code: 'INVALID_OVERRIDE',
                error: ovrCheck.reason || 'Manager override verification failed.',
              });
            }
            overrideClaims = ovrCheck.claims;
          }

          const requestHash = idempotencyKey
            ? computeCanonicalPayloadHash({
                op: operationType,
                branchId,
                body: req.body || {},
              })
            : '';

          // Atomic upfront idempotency lock inside BEGIN ... COMMIT (prevents simultaneous-terminal race)
          if (idempotencyKey) {
            try {
              await conn.query(
                'INSERT INTO `sync_idempotency_keys` (`idempotencyKey`, `operationType`, `status`, `resultDocId`, `processedAt`) VALUES (?, ?, ?, ?, ?)',
                [idempotencyKey, operationType, 'processing', '', new Date().toISOString()]
              );
            } catch (lockErr: any) {
              if (lockErr?.code === 'ER_DUP_ENTRY') {
                let existing: any = null;
                try {
                  const [dupRows]: any = await conn.query(
                    'SELECT status, resultDocId, resultPayload FROM `sync_idempotency_keys` WHERE idempotencyKey = ? LIMIT 1 FOR UPDATE',
                    [idempotencyKey]
                  );
                  existing = dupRows?.[0] || null;
                } catch (selErr: any) {
                  if (selErr?.code === 'ER_BAD_FIELD_ERROR') {
                    const [dupRows]: any = await conn.query(
                      'SELECT status, resultDocId FROM `sync_idempotency_keys` WHERE idempotencyKey = ? LIMIT 1 FOR UPDATE',
                      [idempotencyKey]
                    );
                    existing = dupRows?.[0] || null;
                  } else {
                    throw selErr;
                  }
                }

                if (
                  existing &&
                  (existing.status === 'applied' || existing.status === 'duplicate_ignored')
                ) {
                  let cachedExtra: Record<string, any> = {};
                  if (existing.resultPayload) {
                    try {
                      cachedExtra =
                        typeof existing.resultPayload === 'string'
                          ? JSON.parse(existing.resultPayload)
                          : existing.resultPayload;
                    } catch {}
                  }
                  if (cachedExtra.__requestHash && cachedExtra.__requestHash !== requestHash) {
                    await conn.rollback();
                    await conn.end();
                    conn = null;
                    return res.status(409).json({
                      success: false,
                      code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
                      error:
                        'IDEMPOTENCY_PAYLOAD_MISMATCH: This idempotencyKey was already used for a different transaction payload.',
                    });
                  }
                  await conn.commit();
                  await conn.end();
                  conn = null;
                  const { __requestHash: _rh, ...publicCached } = cachedExtra;
                  return res.json({
                    ...publicCached,
                    success: true,
                    status: 'duplicate_ignored',
                    resultDocId: existing.resultDocId,
                    message: 'Operation already applied (idempotent replay).',
                  });
                }

                await conn.rollback();
                await conn.end();
                conn = null;
                return res.status(409).json({
                  success: false,
                  code: 'IDEMPOTENCY_IN_FLIGHT',
                  error: 'Concurrent duplicate request in progress for this idempotency key.',
                });
              } else if (lockErr?.code === 'ER_NO_SUCH_TABLE') {
                throw new RedTeamSecurityError(
                  'IDEMPOTENCY_UNAVAILABLE',
                  'IDEMPOTENCY_UNAVAILABLE: sync_idempotency_keys table is missing. Financial transactions fail closed without durable idempotency.',
                  503
                );
              } else {
                throw lockErr;
              }
            }
          }

          const result = await work(conn, session, overrideClaims);
          const responseBody = {
            success: true,
            status: 'applied',
            resultDocId: result.docId,
            ...(result.extra || {}),
          };

          if (idempotencyKey) {
            const nowIso = new Date().toISOString();
            const storedPayload = JSON.stringify({
              ...responseBody,
              __requestHash: requestHash,
            });
            try {
              await conn.query(
                'UPDATE `sync_idempotency_keys` SET `status` = ?, `resultDocId` = ?, `resultPayload` = ?, `processedAt` = ? WHERE `idempotencyKey` = ?',
                ['applied', result.docId, storedPayload, nowIso, idempotencyKey]
              );
            } catch (err: any) {
              if (err?.code === 'ER_BAD_FIELD_ERROR') {
                await conn.query(
                  'UPDATE `sync_idempotency_keys` SET `status` = ?, `resultDocId` = ?, `processedAt` = ? WHERE `idempotencyKey` = ?',
                  ['applied', result.docId, nowIso, idempotencyKey]
                );
              } else if (err?.code !== 'ER_NO_SUCH_TABLE') {
                throw err;
              }
            }
          }

          await conn.commit();
          await conn.end();
          conn = null;

          if (overrideClaims?.overrideId) {
            markOverrideConsumedInMemory(overrideClaims.overrideId);
          }

          return res.json(responseBody);
        } catch (txErr: any) {
          const isDeadlock = txErr?.code === 'ER_LOCK_DEADLOCK' || txErr?.errno === 1213;
          if (isDeadlock && attempt < MAX_DEADLOCK_ATTEMPTS) {
            try { await conn.rollback(); } catch {}
            await new Promise((r) => setTimeout(r, 15 * attempt));
            continue;
          }
          throw txErr;
        }
      }
    } catch (err: any) {
      if (conn) {
        try { await conn.rollback(); } catch {}
        try { await conn.end(); } catch {}
      }
      const message = err?.message || 'Transactional ERP operation failed';
      const status =
        err instanceof SaleValidationSecurityError || err instanceof RedTeamSecurityError
          ? err.statusCode
          : message.startsWith('PRICE_TAMPERING_DETECTED') ||
            message.startsWith('DISCOUNT_OVERRIDE_REQUIRED') ||
            message.startsWith('RBAC_FORBIDDEN') ||
            message.startsWith('BRANCH_SCOPE_DENIED') ||
            message.startsWith('WAREHOUSE_BRANCH_MISMATCH') ||
            message.startsWith('COST_OVERRIDE_REQUIRED') ||
            message.startsWith('CASHIER_CASHOUT_OVERRIDE_REQUIRED') ||
            message.startsWith('PO_SUPPLIER_MISMATCH') ||
            message.startsWith('PO_BRANCH_MISMATCH') ||
            message.startsWith('GRN_SUPPLIER_MISMATCH') ||
            message.startsWith('GRN_BRANCH_MISMATCH') ||
            message.startsWith('JOURNAL_BRANCH_DENIED') ||
            message.startsWith('CUSTOMER_MISMATCH') ||
            message.startsWith('INVOICE_OWNERSHIP_DENIED') ||
            message.startsWith('IMMUTABLE_')
          ? 403
          : message.startsWith('IDEMPOTENCY_UNAVAILABLE') ||
            message.startsWith('AUDIT_UNAVAILABLE')
          ? 503
          : message.startsWith('CHEQUE_NOT_FOUND') ||
            message.startsWith('ORIGINAL_SALE_NOT_FOUND') ||
            message.startsWith('BANK_ACCOUNT_NOT_FOUND') ||
            message.startsWith('PO_NOT_FOUND') ||
            message.startsWith('GRN_NOT_FOUND') ||
            message.startsWith('TAILORING_ORDER_NOT_FOUND')
          ? 404
          : message.startsWith('INSUFFICIENT_') ||
            message.startsWith('UNBALANCED_') ||
            message.startsWith('ALREADY_') ||
            message.startsWith('DUPLICATE_') ||
            message.startsWith('CREDIT_LIMIT_') ||
            message.startsWith('OVER_RECEIPT_') ||
            message.startsWith('GRN_EXCEEDS_PO') ||
            message.startsWith('PO_CANCELLED') ||
            message.startsWith('SALE_HAS_RETURNS') ||
            message.startsWith('TAILORING_ALREADY_CONSUMED') ||
            message.startsWith('MISSING_STOCK_BALANCE') ||
            message.startsWith('MISSING_COST_DATA') ||
            message.startsWith('VARIANCE_HOLD') ||
            message.startsWith('VOUCHER_INSUFFICIENT_BALANCE') ||
            message.startsWith('SHIFT_CLOSED') ||
            message.startsWith('SALE_NOT_RETURNABLE') ||
            message.startsWith('SALE_ALREADY_FULLY_RETURNED') ||
            message.startsWith('RETURN_QTY_EXCEEDED') ||
            message.startsWith('INVALID_CHEQUE_TRANSITION') ||
            message.startsWith('FISCAL_PERIOD_') ||
            message.startsWith('IDEMPOTENCY_PAYLOAD_MISMATCH') ||
            err?.code === 'ER_DUP_ENTRY'
          ? 409
          : 400;
      const codeMatch = message.match(/^([A-Z0-9_]+):/);
      return res.status(status).json({
        success: false,
        error: sanitizeServerErrorMessage(err, 'Transactional ERP operation failed'),
        code:
          err instanceof SaleValidationSecurityError || err instanceof RedTeamSecurityError
            ? err.code
            : codeMatch
            ? codeMatch[1]
            : err?.code,
      });
    }
  }

  // POST /api/erp/sales/post
  app.post('/api/erp/sales/post', apiRateLimiter, async (req, res) => {
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    const {
      sale,
      idempotencyKey,
      allowNegativeOverride,
      overrideReason,
      activeShift,
      chequeRecord,
      updatedOrigSales,
    } = req.body || {};

    let validatedSale;
    try {
      validatedSale = validateSalePayloadPreLedger(sale);
    } catch (valErr: any) {
      return res.status(400).json({ success: false, error: valErr?.message || 'Invalid sale payload.' });
    }

    const lineRequestsDiscount = validatedSale.lines.some((l) => Number(l.discountPercent || 0) > 0);
    const requiresDiscountOverride =
      Number(sale.discountTotal || sale.discountAmount || 0) > 0 || lineRequestsDiscount;
    const actionRequired: SensitiveActionType | undefined = allowNegativeOverride
      ? 'stock_adjustment'
      : requiresDiscountOverride
      ? 'discount_override'
      : undefined;

    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        actionRequired,
        validatedSale.locationId,
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestoreSale({
            db: fsDb,
            session,
            signingSecret,
            body: req.body || {},
            overrideToken,
          })
      );
      return;
    }

    await runMySqlErpTx(
      req,
      res,
      actionRequired,
      validatedSale.locationId,
      idempotencyKey || sale.idempotencyKey || `sale_${validatedSale.saleId}`,
      'sale',
      async (conn, session, overrideClaims) => {
        const delta = createEmptyDelta();

        // Load authoritative catalog, pricing rules, settings, and referenced vouchers from DB
        const uniqueFabIds: string[] = Array.from(
          new Set(validatedSale.lines.map((l) => String(l.fabricId || '')).filter(Boolean))
        );
        const fabricsById = new Map<string, Record<string, any>>();
        for (const fabId of uniqueFabIds) {
          const [fabRows]: any = await conn.query(
            'SELECT * FROM `fabrics` WHERE `id` = ? LIMIT 1',
            [fabId]
          );
          if (fabRows?.[0]) {
            const fabRow = { ...fabRows[0] };
            for (const k of Object.keys(fabRow)) {
              if (typeof fabRow[k] === 'string' && (fabRow[k].startsWith('{') || fabRow[k].startsWith('['))) {
                try { fabRow[k] = JSON.parse(fabRow[k]); } catch {}
              }
            }
            fabricsById.set(fabId, fabRow);
          }
        }

        let pricingRules: Array<Record<string, any>> = [];
        try {
          const [prRows]: any = await conn.query('SELECT * FROM `pricing_rules`');
          if (Array.isArray(prRows)) pricingRules = prRows;
        } catch (err: any) {
          if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
        }

        let storeSettingsRow: Record<string, any> | null = null;
        try {
          const [stRows]: any = await conn.query(
            'SELECT * FROM `store_settings` WHERE `id` = ? LIMIT 1',
            ['global_config']
          );
          storeSettingsRow = stRows?.[0] || null;
        } catch (err: any) {
          if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
        }

        const vouchersById = new Map<string, Record<string, any>>();
        if (Array.isArray(sale.appliedReturnVouchers)) {
          for (const av of sale.appliedReturnVouchers) {
            const vId = String(av?.voucherId || av?.id || '').trim();
            if (!vId) continue;
            try {
              const [vRows]: any = await conn.query(
                'SELECT * FROM `return_vouchers` WHERE `id` = ? LIMIT 1 FOR UPDATE',
                [vId]
              );
              if (vRows?.[0]) vouchersById.set(vId, vRows[0]);
            } catch (err: any) {
              if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
            }
          }
        }

        const hasDiscountOverride = Boolean(
          rolePermitsAction(session.role, 'discount_override') ||
            (overrideClaims && overrideClaims.action === 'discount_override')
        );

        // Reconcile EVERY price, tier, discount, tax, grand total, payment tender, and voucher on the server
        const reconciled = reconcileSaleAgainstServerAuthority(sale, {
          fabricsById,
          pricingRules,
          storeSettings: storeSettingsRow,
          vouchersById,
          hasDiscountOverride,
          actorId: session.staffId,
          actorName: session.name || session.username,
          branchId: validatedSale.locationId,
        });

        const storeAllowsNegative = await resolveStoreAllowsNegativeStock(conn);
        const canOverrideNegative = Boolean(
          allowNegativeOverride &&
            (rolePermitsAction(session.role, 'stock_adjustment') ||
              (overrideClaims && overrideClaims.action === 'stock_adjustment'))
        );
        const allowNegative = storeAllowsNegative || canOverrideNegative;

        let totalCogs = 0;
        const enrichedItems: any[] = [];
        for (let idx = 0; idx < reconciled.sale.items.length; idx += 1) {
          const item = reconciled.sale.items[idx] as any;
          const whId = getDefaultWarehouseId(
            validatedSale.locationId,
            item.isReturn ? 'returns' : 'showroom'
          );
          let returnCost: number | undefined;
          if (item.isReturn) {
            // Never trust client-submitted costAtSale: resolve from live branch stock ledger AVCO
            returnCost = await resolveBranchExistingAvgCostSql(
              conn,
              item.fabricId,
              item.variantId,
              validatedSale.locationId
            );
            if (returnCost === undefined) {
              throw new Error(
                `MISSING_COST_DATA: Missing authoritative StockBalance.avgUnitCost for returned SKU ${item.fabricId}.`
              );
            }
          }
          const mov = await applyStockMovementSql(conn, {
            fabricId: item.fabricId,
            variantId: item.variantId,
            branchId: validatedSale.locationId,
            warehouseLocationId: item.warehouseLocationId || whId,
            deltaQty: item.isReturn ? item.quantity : -item.quantity,
            unitCostIncoming: item.isReturn ? returnCost : undefined,
            movementType: item.isReturn ? 'return' : 'sale',
            referenceDocType: 'sale',
            referenceDocId: validatedSale.saleId,
            referenceNumber: validatedSale.invoiceNumber,
            actorId: session.staffId,
            actorName: session.name || session.username,
            idempotencyKey: idempotencyKey || validatedSale.saleId,
            lineIndex: idx,
            allowNegative,
            allowUninitializedBalance: item.isReturn,
          });
          mergeBalanceIntoDelta(delta, mov.balance);
          if (mov.movement) delta.newMovements.push(mov.movement);
          if (mov.costSnapshot) delta.newCostSnapshots.push(mov.costSnapshot);

          if (item.isReturn) {
            totalCogs = roundMoney(totalCogs - mov.totalCostImpact);
          } else {
            totalCogs = roundMoney(totalCogs + mov.totalCostImpact);
          }
          enrichedItems.push({
            ...item,
            costAtSale: mov.unitCostAtEvent,
          });
        }

        const finalCogs = Math.max(0, roundMoney(totalCogs));
        const resolvedIdem = idempotencyKey || sale.idempotencyKey || `sale_${validatedSale.saleId}`;
        const stampedSale: any = {
          ...reconciled.sale,
          items: enrichedItems,
          costOfGoodsSold: finalCogs,
          idempotencyKey: resolvedIdem,
          cashierName: session.name || session.username,
          paymentStatus: reconciled.serverCreditTotal > 0 ? 'partial' : 'paid',
        };
        if (reconciled.serverCreditTotal >= reconciled.serverGrandTotal && reconciled.serverGrandTotal > 0) {
          stampedSale.paymentStatus = 'credit';
        }

        const journalInput = buildPosSaleJournalInput(
          {
            ...stampedSale,
            idempotencyKey: `je_sale_${validatedSale.saleId}`,
          },
          finalCogs,
          session.name || session.username
        );
        const je = await insertJournalAndLinesSql(conn, journalInput);
        delta.newJournalEntries.push(je.entry);
        delta.newJournalLines.push(...je.lines);
        stampedSale.journalEntryId = je.journalEntryId;

        await insertSaleStrictSql(conn, {
          id: stampedSale.id,
          invoiceNumber: stampedSale.invoiceNumber,
          locationId: stampedSale.locationId,
          customerId: stampedSale.customerId || null,
          customerName: stampedSale.customerName || 'Walk-in',
          customerPhone: stampedSale.customerPhone || null,
          date: stampedSale.date || new Date().toISOString(),
          subtotal: reconciled.serverSubtotal,
          discountTotal: reconciled.serverDiscountTotal,
          taxTotal: reconciled.serverTaxTotal,
          grandTotal: reconciled.serverGrandTotal,
          costOfGoodsSold: finalCogs,
          paymentStatus: stampedSale.paymentStatus,
          journalEntryId: je.journalEntryId,
          idempotencyKey: resolvedIdem,
          cashierName: stampedSale.cashierName,
          items: stampedSale.items || [],
          taxBreakdown: stampedSale.taxBreakdown || [],
          payments: stampedSale.payments || {},
        });

        // Authoritative customer & AR credit ledger updates (never trusts client balance/limit/tx)
        const creditAmt = reconciled.serverCreditTotal;
        let serverCreditBalanceAfter: number | undefined;
        if (stampedSale.customerId) {
          const ptsDelta =
            Math.max(0, Number(stampedSale.loyaltyPointsEarned || 0)) -
            Math.max(0, Number(stampedSale.loyaltyPointsUsed || 0));
          let liveCustomerRow: any = null;
          try {
            const [cRows]: any = await conn.query(
              'SELECT * FROM `customers` WHERE id = ? LIMIT 1 FOR UPDATE',
              [stampedSale.customerId]
            );
            liveCustomerRow = cRows?.[0] || null;
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
          }

          if (creditAmt > 0) {
            let liveAccRow: any = null;
            try {
              const [accRows]: any = await conn.query(
                'SELECT * FROM `customer_credit_accounts` WHERE customerId = ? LIMIT 1 FOR UPDATE',
                [stampedSale.customerId]
              );
              liveAccRow = accRows?.[0] || null;
            } catch (err: any) {
              if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
            }

            if (liveAccRow && (liveAccRow.isBlocked === 1 || liveAccRow.isBlocked === true)) {
              throw new Error(
                `CREDIT_LIMIT_BLOCKED: Customer credit account for "${stampedSale.customerId}" is blocked.`
              );
            }
            const prevAccBal = roundMoney(
              Number(
                liveAccRow?.outstandingBalance ??
                  liveCustomerRow?.outstandingBalance ??
                  0
              )
            );
            const effectiveLimit = Number(
              liveAccRow?.creditLimit ?? liveCustomerRow?.creditLimit ?? 0
            );
            const nextAccBal = roundMoney(prevAccBal + creditAmt);
            if (
              effectiveLimit > 0 &&
              nextAccBal > effectiveLimit + 0.01 &&
              !overrideClaims &&
              !rolePermitsAction(session.role, 'credit_limit_change')
            ) {
              throw new Error(
                `CREDIT_LIMIT_EXCEEDED: Credit total ${nextAccBal.toFixed(2)} exceeds limit ${effectiveLimit.toFixed(2)} for customer ${stampedSale.customerId}.`
              );
            }
            serverCreditBalanceAfter = nextAccBal;

            if (liveAccRow) {
              try {
                await conn.query(
                  'UPDATE `customer_credit_accounts` SET `totalCreditSales` = COALESCE(`totalCreditSales`, 0) + ?, `outstandingBalance` = ? WHERE `customerId` = ?',
                  [creditAmt, nextAccBal, stampedSale.customerId]
                );
              } catch (err: any) {
                if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
              }
            }

            const derivedCreditTx = buildServerSaleCreditTx({
              sale: stampedSale,
              creditAmount: creditAmt,
              balanceAfter: nextAccBal,
              actorName: session.name || session.username,
            });
            if (derivedCreditTx) {
              await createCustomerCreditTxSql(conn, {
                id: derivedCreditTx.id,
                customerId: derivedCreditTx.customerId,
                locationId: (derivedCreditTx as any).locationId || stampedSale.locationId,
                type: 'sale_credit',
                amount: derivedCreditTx.amount,
                balanceAfter: nextAccBal,
                referenceNumber: stampedSale.invoiceNumber,
                description: (derivedCreditTx as any).description || `Credit Sale ${stampedSale.invoiceNumber}`,
                createdBy: session.name || session.username,
                date: stampedSale.date,
              });
            }
          }

          if (liveCustomerRow) {
            const nextCustOut = roundMoney(Number(liveCustomerRow.outstandingBalance || 0) + creditAmt);
            const nextCustTotal = roundMoney(
              Number(liveCustomerRow.totalPurchases || 0) + reconciled.serverGrandTotal
            );
            const nextPts = Math.max(0, Number(liveCustomerRow.loyaltyPoints || 0) + ptsDelta);
            await conn.query(
              'UPDATE `customers` SET `outstandingBalance` = ?, `totalPurchases` = ?, `loyaltyPoints` = ? WHERE `id` = ?',
              [nextCustOut, nextCustTotal, nextPts, stampedSale.customerId]
            );
          }
        }

        // Server-derived shift delta update (never accepts client activeShift totals!)
        const shiftId = typeof activeShift?.id === 'string' ? activeShift.id.trim() : undefined;
        if (shiftId) {
          await updateShiftSalesSql(conn, {
            shiftId,
            locationId: stampedSale.locationId,
            cashDelta: reconciled.serverNetCashReceived,
            cardDelta: roundMoney(reconciled.serverCardTotal + reconciled.serverUpiTotal),
            creditDelta: reconciled.serverCreditTotal,
            chequeDelta: reconciled.serverChequeTotal,
            totalSalesDelta: reconciled.serverGrandTotal,
            billsDelta: 1,
          });
        }

        // Server-derived cash transaction (never accepts client cashTx!)
        const derivedCashTx = buildServerSaleCashTx({
          sale: stampedSale,
          netCashAmount: reconciled.serverNetCashReceived,
          shiftId,
          actorId: session.staffId,
          actorName: session.name || session.username,
        });
        if (derivedCashTx) {
          await recordCashMovementSql(conn, {
            id: derivedCashTx.id,
            locationId: derivedCashTx.locationId,
            shiftId,
            type: 'cash_in',
            category: 'sale',
            amount: derivedCashTx.amount,
            description: derivedCashTx.description,
            referenceId: stampedSale.id,
            paymentMode: 'cash',
            performedBy: session.name || session.username,
            operatorId: session.staffId,
            date: derivedCashTx.date,
          });
        }

        // Server-validated cheque record locked to reconciled cheque payment amount
        if (reconciled.serverChequeTotal > 0 && chequeRecord?.id && chequeRecord?.chequeNumber) {
          await upsertUniqueChequeSql(conn, {
            id: String(chequeRecord.id),
            chequeNumber: String(chequeRecord.chequeNumber).trim(),
            bankName: String(chequeRecord.bankName || '').slice(0, 120),
            amount: reconciled.serverChequeTotal,
            dueDate: chequeRecord.dueDate || stampedSale.date,
            status: 'pending',
            type: 'received',
            partyName: stampedSale.customerName || 'Walk-in',
            customerId: stampedSale.customerId || null,
            referenceId: stampedSale.id,
            locationId: stampedSale.locationId,
            createdAt: new Date().toISOString(),
          });
        }

        // Server-verified return voucher redemptions (never trusts client redeemedVouchers array)
        for (const vr of reconciled.verifiedVoucherRedemptions) {
          await redeemReturnVoucherSql(conn, {
            voucherId: vr.voucherId,
            redeemedAmount: vr.redeemedAmount,
            saleId: stampedSale.id,
            invoiceNumber: stampedSale.invoiceNumber,
            actorName: session.name || session.username,
          });
        }

        // Allow updating original sale returnStatus strictly within same branch and allowlisted status enum
        if (Array.isArray(updatedOrigSales)) {
          for (const origUpd of updatedOrigSales) {
            if (origUpd?.id && origUpd?.returnStatus) {
              await updateOriginalSaleReturnStatusSql(
                conn,
                String(origUpd.id),
                String(origUpd.returnStatus),
                stampedSale.locationId
              );
            }
          }
        }

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: stampedSale.locationId,
            action: canOverrideNegative ? 'SALE_NEGATIVE_STOCK_OVERRIDE' : 'SALE_POSTED',
            targetEntity: 'sales',
            targetId: stampedSale.id,
            newValue: {
              subtotal: reconciled.serverSubtotal,
              discountTotal: reconciled.serverDiscountTotal,
              taxTotal: reconciled.serverTaxTotal,
              grandTotal: reconciled.serverGrandTotal,
              cogs: finalCogs,
              journalEntryId: je.journalEntryId,
              negativeStockOverride: canOverrideNegative,
              discountOverride: reconciled.requiresDiscountOverride,
            },
            reason: overrideReason || (canOverrideNegative ? 'Manager negative stock override' : undefined),
            approvedById:
              overrideClaims?.approverId || (canOverrideNegative ? session.staffId : undefined),
            approvedByName:
              overrideClaims?.approverName ||
              (canOverrideNegative ? session.name || session.username : undefined),
            referenceTxId: stampedSale.invoiceNumber,
          })
        );
        delta.newAuditEvents.push(audit);

        return {
          docId: stampedSale.id,
          extra: {
            sale: stampedSale,
            costOfGoodsSold: finalCogs,
            journalEntryId: je.journalEntryId,
            creditBalanceAfter: serverCreditBalanceAfter,
            delta,
          },
        };
      }
    );
  });

  // POST /api/erp/sales/void (Authoritative Sale Void + Restock + Reversing GL)
  app.post('/api/erp/sales/void', apiRateLimiter, async (req, res) => {
    const { saleId, reason, locationId, idempotencyKey } = req.body || {};
    const cleanReason = String(reason || '').trim();
    if (!saleId || cleanReason.length < 3) {
      return res.status(400).json({
        success: false,
        error: 'saleId and a void reason (minimum 3 characters) are required.',
      });
    }

    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'sale_void',
        String(locationId || 'all'),
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestoreSaleVoid({
            db: fsDb,
            session,
            signingSecret,
            body: req.body || {},
            overrideToken,
          })
      );
      return;
    }

    await runMySqlErpTx(
      req,
      res,
      'sale_void',
      String(locationId || 'all'),
      idempotencyKey || `void_sale_${saleId}`,
      'sale_void',
      async (conn, session, overrideClaims) => {
        const [saleRows]: any = await conn.query(
          'SELECT * FROM `sales` WHERE id = ? LIMIT 1 FOR UPDATE',
          [saleId]
        );
        const rawSale = saleRows?.[0];
        if (!rawSale) {
          throw new Error(`Sale "${saleId}" not found.`);
        }
        const parsedSale: any = {
          ...rawSale,
          items: typeof rawSale.items === 'string' ? JSON.parse(rawSale.items) : rawSale.items || [],
          taxBreakdown:
            typeof rawSale.taxBreakdown === 'string'
              ? JSON.parse(rawSale.taxBreakdown)
              : rawSale.taxBreakdown || [],
          payments:
            typeof rawSale.payments === 'string'
              ? JSON.parse(rawSale.payments)
              : rawSale.payments || {},
        };
        if (parsedSale.status === 'VOIDED' || parsedSale.paymentStatus === 'VOIDED') {
          throw new Error(`ALREADY_VOIDED: Sale ${parsedSale.invoiceNumber || saleId} is already voided.`);
        }
        if (!userHasBranchAccess(session, parsedSale.locationId)) {
          throw new Error(
            `BRANCH_SCOPE_DENIED: Operator lacks permission to void sales in branch ${parsedSale.locationId}.`
          );
        }
        // Reject voiding a sale that already has partial/full returns or exchanges
        const retStatusLower = String(parsedSale.returnStatus || '').toLowerCase();
        if (retStatusLower === 'partial_return' || retStatusLower === 'full_return' || retStatusLower === 'exchanged') {
          throw new RedTeamSecurityError(
            'SALE_HAS_RETURNS',
            `Sale "${parsedSale.invoiceNumber || saleId}" has status "${parsedSale.returnStatus}" and cannot be voided.`,
            409
          );
        }
        try {
          const [existingRets]: any = await conn.query(
            'SELECT `id` FROM `returns` WHERE `originalSaleId` = ? LIMIT 1 FOR UPDATE',
            [saleId]
          );
          if (existingRets?.[0]) {
            throw new RedTeamSecurityError(
              'SALE_HAS_RETURNS',
              `Sale "${parsedSale.invoiceNumber || saleId}" already has return record "${existingRets[0].id}" and cannot be voided.`,
              409
            );
          }
        } catch (retErr: any) {
          if (retErr instanceof RedTeamSecurityError) throw retErr;
          if (retErr?.code !== 'ER_NO_SUCH_TABLE') throw retErr;
        }

        const delta = createEmptyDelta();
        for (let idx = 0; idx < (parsedSale.items || []).length; idx += 1) {
          const norm = normalizeSaleLineItem(parsedSale.items[idx]);
          if (!norm.fabricId || norm.quantity <= 0) continue;
          const whId = getDefaultWarehouseId(
            parsedSale.locationId,
            norm.isReturn ? 'returns' : 'showroom'
          );
          let resolvedCost =
            norm.costAtSale !== undefined && Number.isFinite(Number(norm.costAtSale))
              ? Number(norm.costAtSale)
              : await resolveBranchExistingAvgCostSql(
                  conn,
                  norm.fabricId,
                  norm.variantId,
                  parsedSale.locationId
                );
          if (resolvedCost === undefined) {
            throw new Error(
              `MISSING_COST_DATA: Cannot void sale ${parsedSale.invoiceNumber || saleId}; missing costAtSale and StockBalance.avgUnitCost for SKU ${norm.fabricId}.`
            );
          }
          const mov = await applyStockMovementSql(conn, {
            fabricId: norm.fabricId,
            variantId: norm.variantId,
            branchId: parsedSale.locationId,
            warehouseLocationId: norm.raw?.warehouseLocationId || whId,
            deltaQty: norm.isReturn ? -norm.quantity : norm.quantity,
            unitCostIncoming: norm.isReturn ? undefined : resolvedCost,
            movementType: norm.isReturn ? 'stock_adjustment' : 'return',
            referenceDocType: 'sale_void',
            referenceDocId: parsedSale.id,
            referenceNumber: parsedSale.invoiceNumber,
            reason: `Void ${parsedSale.invoiceNumber}: ${cleanReason}`,
            actorId: session.staffId,
            actorName: session.name || session.username,
            idempotencyKey: idempotencyKey || `void_${parsedSale.id}`,
            lineIndex: idx,
            allowNegative: true,
            allowUninitializedBalance: !norm.isReturn,
          });
          mergeBalanceIntoDelta(delta, mov.balance);
          if (mov.movement) delta.newMovements.push(mov.movement);
          if (mov.costSnapshot) delta.newCostSnapshots.push(mov.costSnapshot);
        }

        const jeInput = buildSaleVoidJournalInput(
          parsedSale,
          session.name || session.username,
          cleanReason
        );
        let jeId: string | undefined;
        if (jeInput) {
          const je = await insertJournalAndLinesSql(conn, jeInput);
          delta.newJournalEntries.push(je.entry);
          delta.newJournalLines.push(...je.lines);
          jeId = je.journalEntryId;
        }

        const nowIso = new Date().toISOString();
        const approverName =
          overrideClaims?.approverName || session.name || session.username;
        const voidedSale = {
          ...parsedSale,
          status: 'VOIDED',
          paymentStatus: 'VOIDED',
          voidReason: cleanReason,
          authorizedBy: approverName,
          voidedAt: nowIso,
        };

        try {
          await conn.query(
            'UPDATE `sales` SET `status` = ?, `paymentStatus` = ?, `voidReason` = ?, `authorizedBy` = ?, `voidedAt` = ? WHERE `id` = ?',
            ['VOIDED', 'VOIDED', cleanReason, approverName, nowIso, parsedSale.id]
          );
        } catch (err: any) {
          if (err?.code === 'ER_BAD_FIELD_ERROR') {
            await conn.query(
              'UPDATE `sales` SET `paymentStatus` = ? WHERE `id` = ?',
              ['VOIDED', parsedSale.id]
            );
          } else {
            throw err;
          }
        }

        const creditAmt = roundMoney(Number(parsedSale.payments?.creditHandExchange || 0));
        if (creditAmt > 0 && parsedSale.customerId) {
          try {
            await conn.query(
              'UPDATE `customer_credit_accounts` SET `outstandingBalance` = GREATEST(0, `outstandingBalance` - ?) WHERE `customerId` = ?',
              [creditAmt, parsedSale.customerId]
            );
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
          }
          try {
            await conn.query(
              'UPDATE `customers` SET `outstandingBalance` = GREATEST(0, COALESCE(`outstandingBalance`, 0) - ?) WHERE `id` = ?',
              [creditAmt, parsedSale.customerId]
            );
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
          }
        }

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: parsedSale.locationId,
            action: 'SALE_VOIDED',
            targetEntity: 'sales',
            targetId: parsedSale.id,
            previousValue: {
              invoiceNumber: parsedSale.invoiceNumber,
              grandTotal: parsedSale.grandTotal,
              paymentStatus: parsedSale.paymentStatus,
            },
            newValue: { status: 'VOIDED', journalEntryId: jeId },
            reason: cleanReason,
            approvedById: overrideClaims?.approverId || session.staffId,
            approvedByName: approverName,
            referenceTxId: parsedSale.invoiceNumber,
          })
        );
        delta.newAuditEvents.push(audit);

        return {
          docId: parsedSale.id,
          extra: { voidedSale, journalEntryId: jeId, delta },
        };
      }
    );
  });

  // POST /api/erp/returns/post
  app.post('/api/erp/returns/post', apiRateLimiter, async (req, res) => {
    const returnRecord = req.body?.returnRecord || req.body?.ret;
    const {
      idempotencyKey,
      allowNegativeOverride,
      shiftUpdate,
    } = req.body || {};

    if (!returnRecord?.id || !returnRecord?.locationId) {
      return res.status(400).json({ success: false, error: 'Valid returnRecord required.' });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'refund_return',
        returnRecord.locationId,
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestoreReturn({
            db: fsDb,
            session,
            signingSecret,
            body: req.body || {},
            overrideToken,
          })
      );
      return;
    }
    await runMySqlErpTx(
      req,
      res,
      'refund_return',
      returnRecord.locationId,
      idempotencyKey || returnRecord.idempotencyKey || `ret_${returnRecord.id}`,
      'return',
      async (conn, session, overrideClaims) => {
        const delta = createEmptyDelta();

        // 1. Lock original sale row & load prior returns inside the ACID transaction
        let origSale: any = null;
        if (returnRecord.originalSaleId || returnRecord.originalInvoiceNumber) {
          try {
            const [origRows]: any = returnRecord.originalSaleId
              ? await conn.query('SELECT * FROM `sales` WHERE id = ? LIMIT 1 FOR UPDATE', [
                  returnRecord.originalSaleId,
                ])
              : await conn.query(
                  'SELECT * FROM `sales` WHERE invoiceNumber = ? LIMIT 1 FOR UPDATE',
                  [returnRecord.originalInvoiceNumber]
                );
            if (origRows?.[0]) {
              const row = origRows[0];
              origSale = {
                ...row,
                items: typeof row.items === 'string' ? JSON.parse(row.items) : row.items || [],
              };
            }
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
          }
        }

        let priorReturns: any[] = [];
        if (origSale?.invoiceNumber || returnRecord.originalInvoiceNumber) {
          const invNo = origSale?.invoiceNumber || returnRecord.originalInvoiceNumber;
          try {
            const [prRows]: any = await conn.query(
              'SELECT id, originalInvoiceNumber, totalRefundValue, returnedItems FROM `returns` WHERE originalInvoiceNumber = ? FOR UPDATE',
              [invNo]
            );
            priorReturns = (prRows || []).map((r: any) => ({
              ...r,
              returnedItems:
                typeof r.returnedItems === 'string'
                  ? JSON.parse(r.returnedItems)
                  : r.returnedItems || [],
            }));
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
          }
        }

        // 2. Validate return strictly against authoritative historical state (never trust client restockCogs/costAtSale/side effects)
        const validated = validateAndBuildAuthoritativeReturn({
          rawReturn: returnRecord,
          origSale,
          priorReturns,
          actorId: session.staffId,
          actorName: session.name || session.username,
          shiftId: shiftUpdate?.id ? String(shiftUpdate.id) : undefined,
        });
        const safeReturn = validated.sanitizedReturn;

        let computedRestockCogs = 0;
        for (let idx = 0; idx < safeReturn.returnedItems.length; idx += 1) {
          const ri = safeReturn.returnedItems[idx];
          const restockCond = String((ri as any).restockCondition || '').toLowerCase();
          if (restockCond === 'damaged') continue;
          const qty = Math.abs(Number(ri.quantity || 0));
          if (qty <= 0) continue;

          const variantId = ri.variantId || 'base';
          const lineKey = `${ri.fabricId}__${variantId}`;
          const verifiedOrigCost = validated.verifiedItemCostsByKey.get(lineKey);
          const explicitCost =
            verifiedOrigCost !== undefined && verifiedOrigCost > 0
              ? verifiedOrigCost
              : await resolveBranchExistingAvgCostSql(
                  conn,
                  ri.fabricId,
                  variantId,
                  safeReturn.locationId
                );
          if (explicitCost === undefined) {
            throw new Error(
              `MISSING_COST_DATA: Cannot process return for SKU ${ri.fabricId} without original costAtSale or branch StockBalance.avgUnitCost.`
            );
          }

          const mov = await applyStockMovementSql(conn, {
            fabricId: ri.fabricId,
            variantId,
            branchId: safeReturn.locationId,
            warehouseLocationId: getDefaultWarehouseId(safeReturn.locationId, 'returns'),
            deltaQty: qty,
            unitCostIncoming: explicitCost,
            movementType: 'return',
            referenceDocType: 'return',
            referenceDocId: safeReturn.id,
            referenceNumber: safeReturn.returnNumber,
            actorId: session.staffId,
            actorName: session.name || session.username,
            idempotencyKey: idempotencyKey || safeReturn.id,
            lineIndex: idx,
            allowUninitializedBalance: true,
          });
          mergeBalanceIntoDelta(delta, mov.balance);
          if (mov.movement) delta.newMovements.push(mov.movement);
          if (mov.costSnapshot) delta.newCostSnapshots.push(mov.costSnapshot);
          computedRestockCogs = roundMoney(computedRestockCogs + mov.totalCostImpact);
        }

        // Deduct exchange items if this return is a product exchange
        if (Array.isArray(safeReturn.exchangeItems) && safeReturn.exchangeItems.length > 0) {
          const storeAllowsNegative = await resolveStoreAllowsNegativeStock(conn);
          const allowNegative =
            storeAllowsNegative ||
            Boolean(
              allowNegativeOverride &&
                (rolePermitsAction(session.role, 'stock_adjustment') || overrideClaims)
            );
          for (let eIdx = 0; eIdx < safeReturn.exchangeItems.length; eIdx += 1) {
            const norm = normalizeSaleLineItem(safeReturn.exchangeItems[eIdx]);
            if (!norm.fabricId || norm.quantity <= 0) continue;
            const mov = await applyStockMovementSql(conn, {
              fabricId: norm.fabricId,
              variantId: norm.variantId,
              branchId: safeReturn.locationId,
              warehouseLocationId: getDefaultWarehouseId(safeReturn.locationId, 'showroom'),
              deltaQty: -norm.quantity,
              movementType: 'sale',
              referenceDocType: 'return_exchange',
              referenceDocId: safeReturn.id,
              referenceNumber: safeReturn.returnNumber,
              actorId: session.staffId,
              actorName: session.name || session.username,
              idempotencyKey: `${idempotencyKey || safeReturn.id}_ex`,
              lineIndex: eIdx,
              allowNegative,
            });
            mergeBalanceIntoDelta(delta, mov.balance);
            if (mov.movement) delta.newMovements.push(mov.movement);
          }
        }

        const journalInput = buildReturnJournalInput({
          ret: safeReturn,
          restockedCostTotal: computedRestockCogs,
          taxReversedTotal: validated.serverTaxReversedTotal,
          createdBy: session.name || session.username,
        });
        const je = await insertJournalAndLinesSql(conn, journalInput);
        delta.newJournalEntries.push(je.entry);
        delta.newJournalLines.push(...je.lines);

        await insertReturnStrictSql(conn, {
          id: safeReturn.id,
          returnNumber: safeReturn.returnNumber || safeReturn.id,
          originalSaleId: origSale?.id || safeReturn.originalSaleId || null,
          originalInvoiceNumber: origSale?.invoiceNumber || safeReturn.originalInvoiceNumber || null,
          locationId: safeReturn.locationId,
          date: safeReturn.date || new Date().toISOString(),
          type: safeReturn.type || 'refund',
          taxReversedTotal: validated.serverTaxReversedTotal,
          totalRefundValue: validated.serverTotalRefundValue,
          differenceAmount: Number(safeReturn.differenceAmount || 0),
          settlementMethod: safeReturn.settlementMethod || 'cash',
          returnedItems: safeReturn.returnedItems || [],
        });

        if (origSale?.id) {
          await updateOriginalSaleReturnStatusSql(
            conn,
            origSale.id,
            validated.nextOrigReturnStatus,
            origSale.locationId
          );
        }

        if (validated.derivedVoucher) {
          await insertReturnVoucherStrictSql(conn, validated.derivedVoucher as any);
        }

        if (validated.derivedCreditTx && safeReturn.customerId) {
          const creditAmt = validated.serverTotalRefundValue;
          let nextBal = 0;
          try {
            const [accRows]: any = await conn.query(
              'SELECT outstandingBalance FROM `customer_credit_accounts` WHERE customerId = ? LIMIT 1 FOR UPDATE',
              [safeReturn.customerId]
            );
            if (accRows?.[0]) {
              nextBal = Math.max(0, roundMoney(Number(accRows[0].outstandingBalance || 0) - creditAmt));
              await conn.query(
                'UPDATE `customer_credit_accounts` SET `outstandingBalance` = ? WHERE `customerId` = ?',
                [nextBal, safeReturn.customerId]
              );
            }
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
          }
          try {
            await conn.query(
              'UPDATE `customers` SET `outstandingBalance` = GREATEST(0, COALESCE(`outstandingBalance`, 0) - ?) WHERE `id` = ?',
              [creditAmt, safeReturn.customerId]
            );
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
          }
          await createCustomerCreditTxSql(conn, {
            id: validated.derivedCreditTx.id,
            customerId: safeReturn.customerId,
            locationId: safeReturn.locationId,
            type: 'credit_note_return',
            amount: creditAmt,
            balanceAfter: nextBal,
            referenceNumber: safeReturn.returnNumber || safeReturn.id,
            description: (validated.derivedCreditTx as any).description,
            createdBy: session.name || session.username,
            date: safeReturn.date,
          });
        }

        if (validated.derivedCashTx) {
          await recordCashMovementSql(conn, {
            id: validated.derivedCashTx.id,
            locationId: safeReturn.locationId,
            shiftId: shiftUpdate?.id ? String(shiftUpdate.id) : null,
            type: 'cash_out',
            category: 'refund',
            amount: validated.derivedCashTx.amount,
            description: validated.derivedCashTx.description,
            referenceId: safeReturn.id,
            paymentMode: 'cash',
            performedBy: session.name || session.username,
            operatorId: session.staffId,
            date: safeReturn.date,
          });
          if (shiftUpdate?.id) {
            await updateShiftNonSaleCashSql(conn, {
              shiftId: String(shiftUpdate.id),
              locationId: safeReturn.locationId,
              cashRefundsDelta: validated.derivedCashTx.amount,
            });
          }
        }

        if (validated.derivedInterBranchSettlement) {
          await recordInterBranchSettlementSql(conn, {
            id: validated.derivedInterBranchSettlement.id,
            originLocationId: (validated.derivedInterBranchSettlement as any).originLocationId,
            returningLocationId: safeReturn.locationId,
            amount: validated.derivedInterBranchSettlement.amount,
            referenceId: safeReturn.id,
            createdBy: session.name || session.username,
          });
        }

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: safeReturn.locationId,
            action: 'RETURN_POSTED',
            targetEntity: 'returns',
            targetId: safeReturn.id,
            newValue: {
              totalRefundValue: validated.serverTotalRefundValue,
              originalSaleId: origSale?.id || null,
              isCrossBranch: validated.isCrossBranch,
              journalEntryId: je.journalEntryId,
            },
            referenceTxId: safeReturn.returnNumber,
          })
        );
        delta.newAuditEvents.push(audit);

        return {
          docId: safeReturn.id,
          extra: {
            returnRecord: safeReturn,
            journalEntryId: je.journalEntryId,
            restockedCostTotal: computedRestockCogs,
            issuedVoucher: validated.derivedVoucher,
            delta,
          },
        };
      }
    );
  });

  // POST /api/erp/credit/payment (Authoritative Customer AR Credit Collection)
  app.post('/api/erp/credit/payment', apiRateLimiter, async (req, res) => {
    const {
      txId,
      customerId,
      customerName,
      locationId,
      amount,
      paymentMode,
      referenceNumber,
      notes,
      idempotencyKey,
      creditTx,
      bankAccountId,
      cashTx,
      activeShift,
      chequeRecord,
    } = req.body || {};

    if (!customerId || !locationId || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      return res.status(400).json({
        success: false,
        error: 'customerId, locationId, and positive amount are required.',
      });
    }
    const paymentId = txId || creditTx?.id || `crpay_${Date.now()}`;

    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'cash_operation',
        locationId,
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestoreCustomerPayment({
            db: fsDb,
            session,
            signingSecret,
            body: req.body || {},
            overrideToken,
          })
      );
      return;
    }

    await runMySqlErpTx(
      req,
      res,
      'cash_operation',
      locationId,
      idempotencyKey || `ar_pay_${paymentId}`,
      'customer_credit_payment',
      async (conn, session) => {
        const delta = createEmptyDelta();
        const payAmt = validatePositiveMoneyAmount(amount, 'payment amount');
        const now = new Date().toISOString();

        const je = await insertJournalAndLinesSql(
          conn,
          buildCustomerPaymentJournalInput({
            txId: paymentId,
            customerId,
            customerName: customerName || 'Customer',
            locationId,
            date: now.slice(0, 10),
            amount: payAmt,
            paymentMode: paymentMode || 'cash',
            referenceNumber,
            createdBy: session.name || session.username,
          })
        );
        delta.newJournalEntries.push(je.entry);
        delta.newJournalLines.push(...je.lines);

        let nextAccBal: number | undefined;
        let lockedAccBal: number | undefined;
        try {
          const [accRows]: any = await conn.query(
            'SELECT outstandingBalance FROM `customer_credit_accounts` WHERE customerId = ? LIMIT 1 FOR UPDATE',
            [customerId]
          );
          if (accRows?.[0]) {
            lockedAccBal = roundMoney(Number(accRows[0].outstandingBalance || 0));
            if (payAmt > lockedAccBal + 0.01) {
              throw new RedTeamSecurityError(
                'OVERPAYMENT_NOT_ALLOWED',
                `Payment (${payAmt.toFixed(2)}) exceeds customer outstanding AR balance (${lockedAccBal.toFixed(2)}).`,
                400
              );
            }
            nextAccBal = Math.max(0, roundMoney(lockedAccBal - payAmt));
            await conn.query(
              'UPDATE `customer_credit_accounts` SET `totalPaymentsReceived` = COALESCE(`totalPaymentsReceived`, 0) + ?, `outstandingBalance` = ?, `lastPaymentDate` = ?, `lastPaymentAmount` = ? WHERE `customerId` = ?',
              [payAmt, nextAccBal, now, payAmt, customerId]
            );
          }
        } catch (err: any) {
          if (err instanceof RedTeamSecurityError) throw err;
          if (err?.code === 'ER_BAD_FIELD_ERROR') {
            await conn.query(
              'UPDATE `customer_credit_accounts` SET `outstandingBalance` = GREATEST(0, `outstandingBalance` - ?), `lastPaymentDate` = ? WHERE `customerId` = ?',
              [payAmt, now, customerId]
            );
          } else if (err?.code !== 'ER_NO_SUCH_TABLE') {
            throw err;
          }
        }

        try {
          const [custRows]: any = await conn.query(
            'SELECT outstandingBalance FROM `customers` WHERE id = ? LIMIT 1 FOR UPDATE',
            [customerId]
          );
          if (custRows?.[0]) {
            const lockedCustBal = roundMoney(Number(custRows[0].outstandingBalance || 0));
            if (lockedAccBal === undefined && payAmt > lockedCustBal + 0.01) {
              throw new RedTeamSecurityError(
                'OVERPAYMENT_NOT_ALLOWED',
                `Payment (${payAmt.toFixed(2)}) exceeds customer outstanding balance (${lockedCustBal.toFixed(2)}).`,
                400
              );
            }
            const nextCustBal = Math.max(0, roundMoney(lockedCustBal - payAmt));
            if (nextAccBal === undefined) nextAccBal = nextCustBal;
            await conn.query(
              'UPDATE `customers` SET `outstandingBalance` = ? WHERE `id` = ?',
              [nextCustBal, customerId]
            );
          }
        } catch (err: any) {
          if (err instanceof RedTeamSecurityError) throw err;
          if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
        }

        const derivedCreditTxId = String(creditTx?.id || paymentId);
        await createCustomerCreditTxSql(conn, {
          id: derivedCreditTxId,
          customerId,
          locationId,
          type: 'payment_received',
          amount: payAmt,
          balanceAfter: nextAccBal ?? 0,
          referenceNumber: referenceNumber || paymentId,
          description: notes || `Customer AR Payment ${referenceNumber || paymentId}`,
          createdBy: session.name || session.username,
          date: now,
        });
        if (bankAccountId) {
          await updateBankBalanceScopedSql(conn, {
            bankAccountId: String(bankAccountId),
            branchId: locationId,
            deltaAmount: payAmt,
          });
        }
        if ((paymentMode || 'cash') === 'cash') {
          await recordCashMovementSql(conn, {
            id: cashTx?.id ? String(cashTx.id) : `ctx_crpay_${paymentId}`,
            locationId,
            shiftId: activeShift?.id ? String(activeShift.id) : null,
            type: 'cash_in',
            category: 'credit_payment',
            amount: payAmt,
            description: `AR Payment ${referenceNumber || paymentId}`,
            referenceId: paymentId,
            paymentMode: 'cash',
            performedBy: session.name || session.username,
            operatorId: session.staffId,
            date: now,
          });
          if (activeShift?.id) {
            await updateShiftNonSaleCashSql(conn, {
              shiftId: String(activeShift.id),
              locationId,
              nonSaleCashInDelta: payAmt,
            });
          }
        }
        if (chequeRecord) {
          await upsertUniqueChequeSql(
            conn,
            buildServerVerifiedChequeRecord({
              rawCheque: chequeRecord,
              authoritativeAmount: payAmt,
              locationId,
              partyId: String(customerId),
              partyName: String(customerName || 'Customer'),
              expectedType: 'received',
            })
          );
        }

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: locationId,
            action: 'CUSTOMER_CREDIT_PAYMENT',
            targetEntity: 'customer_credit_accounts',
            targetId: customerId,
            newValue: { amount: payAmt, paymentMode, journalEntryId: je.journalEntryId },
            reason: notes,
            referenceTxId: referenceNumber || paymentId,
          })
        );
        delta.newAuditEvents.push(audit);

        const serverCreditTx = {
          id: derivedCreditTxId,
          customerId,
          locationId,
          type: 'payment_received',
          amount: payAmt,
          balanceAfter: nextAccBal ?? 0,
          referenceNumber: referenceNumber || paymentId,
          description: notes || `Customer AR Payment ${referenceNumber || paymentId}`,
          paymentMode: paymentMode || 'cash',
          createdBy: session.name || session.username,
          date: now,
        };
        return {
          docId: paymentId,
          extra: {
            creditTx: serverCreditTx,
            journalEntryId: je.journalEntryId,
            amount: payAmt,
            delta,
          },
        };
      }
    );
  });

  // POST /api/erp/stock/adjust and /api/erp/inventory/adjust
  const handleStockAdjust: express.RequestHandler = async (req, res) => {
    const {
      fabricId,
      fabricName,
      variantId,
      branchId,
      warehouseLocationId,
      deltaQty,
      unitCost,
      movementType,
      reason,
      allowNegativeOverride,
      idempotencyKey,
    } = req.body || {};
    if (!fabricId || !branchId || !Number.isFinite(Number(deltaQty)) || Number(deltaQty) === 0) {
      return res.status(400).json({
        success: false,
        error: 'fabricId, branchId, and non-zero finite deltaQty are required.',
      });
    }
    const key = idempotencyKey || `adj_${fabricId}_${Date.now()}`;
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'stock_adjustment',
        branchId,
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestoreStockAdjust({
            db: fsDb,
            session,
            signingSecret,
            body: req.body || {},
            overrideToken,
          })
      );
      return;
    }
    await runMySqlErpTx(
      req,
      res,
      'stock_adjustment',
      branchId,
      key,
      'stock_adjustment',
      async (conn, session, overrideClaims) => {
        const delta = createEmptyDelta();
        const storeAllowsNegative = await resolveStoreAllowsNegativeStock(conn);
        const canOverrideNegative = Boolean(
          allowNegativeOverride &&
            (rolePermitsAction(session.role, 'stock_adjustment') || overrideClaims)
        );
        const allowNegative = storeAllowsNegative || canOverrideNegative;
        const qtyNum = Number(deltaQty);
        const whId = warehouseLocationId || getDefaultWarehouseId(branchId, 'showroom');

        let validatedIncomingCost = unitCost !== undefined ? Number(unitCost) : undefined;
        if (qtyNum > 0) {
          const existingAvg = await resolveBranchExistingAvgCostSql(
            conn,
            fabricId,
            variantId || 'base',
            branchId
          );
          validatedIncomingCost = validatePositiveAdjustmentUnitCost({
            existingAvgCost: existingAvg,
            clientUnitCost: validatedIncomingCost,
            hasOverride: Boolean(overrideClaims),
            isManagerOrAbove:
              session.role === 'super_admin' ||
              session.role === 'branch_admin' ||
              session.role === 'store_manager',
          });
        }

        const mov = await applyStockMovementSql(conn, {
          fabricId,
          variantId: variantId || 'base',
          branchId,
          warehouseLocationId: whId,
          deltaQty: qtyNum,
          unitCostIncoming: validatedIncomingCost,
          movementType: movementType || 'stock_adjustment',
          referenceDocType: 'stock_adjustment',
          referenceDocId: key,
          reason: reason || 'Manual stock adjustment',
          actorId: session.staffId,
          actorName: session.name || session.username,
          idempotencyKey: key,
          allowNegative,
          allowUninitializedBalance: qtyNum > 0,
        });
        mergeBalanceIntoDelta(delta, mov.balance);
        if (mov.movement) delta.newMovements.push(mov.movement);
        if (mov.costSnapshot) delta.newCostSnapshots.push(mov.costSnapshot);

        // GL parity with orchestrateManualStockAdjustmentErpEffects
        let journalEntryId: string | undefined;
        if (mov.totalCostImpact > 0 && mov.movement) {
          const je = await insertJournalAndLinesSql(conn, {
            postingDate: new Date().toISOString().slice(0, 10),
            locationId: branchId,
            sourceModule: 'stock_adjustment',
            sourceDocumentId: mov.movement.id,
            sourceReference: mov.movement.movementNumber,
            description: `Stock ${movementType || 'stock_adjustment'}: ${fabricName || fabricId} (${reason || 'Adjustment'})`,
            idempotencyKey: `je_${key}`,
            createdBy: session.name || session.username,
            lines:
              qtyNum < 0
                ? [
                    {
                      controlType: 'shrinkage_damage',
                      debit: mov.totalCostImpact,
                      locationId: branchId,
                      memo: reason || 'Stock shrinkage/damage adjustment',
                    },
                    {
                      controlType: 'inventory',
                      credit: mov.totalCostImpact,
                      locationId: branchId,
                      memo: mov.movement.movementNumber,
                    },
                  ]
                : [
                    {
                      controlType: 'inventory',
                      debit: mov.totalCostImpact,
                      locationId: branchId,
                      memo: reason || 'Stock positive adjustment',
                    },
                    {
                      controlType: 'opening_balance_equity',
                      credit: mov.totalCostImpact,
                      locationId: branchId,
                      memo: mov.movement.movementNumber,
                    },
                  ],
          });
          delta.newJournalEntries.push(je.entry);
          delta.newJournalLines.push(...je.lines);
          journalEntryId = je.journalEntryId;
        }

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId,
            action: overrideClaims ? 'STOCK_ADJUSTED_WITH_OVERRIDE' : 'STOCK_ADJUSTED',
            targetEntity: 'stock_balances',
            targetId: mov.balance.id,
            newValue: {
              deltaQty: qtyNum,
              balanceAfter: mov.balanceAfter,
              costImpact: mov.totalCostImpact,
              journalEntryId,
            },
            reason: reason || 'Manual stock adjustment',
            approvedById: overrideClaims?.approverId,
            approvedByName: overrideClaims?.approverName,
            referenceTxId: mov.movement?.movementNumber,
          })
        );
        delta.newAuditEvents.push(audit);

        return {
          docId: mov.balance.id,
          extra: {
            unitCostAtEvent: mov.unitCostAtEvent,
            totalCostImpact: mov.totalCostImpact,
            balanceAfter: mov.balanceAfter,
            journalEntryId,
            delta,
          },
        };
      }
    );
  };
  app.post('/api/erp/inventory/adjust', apiRateLimiter, handleStockAdjust);
  app.post('/api/erp/stock/adjust', apiRateLimiter, handleStockAdjust);

  // POST /api/erp/fabrics/pricing (Audited, locked, idempotent pricing/cost/tax/supplier updates)
  app.post('/api/erp/fabrics/pricing', apiRateLimiter, async (req, res) => {
    const { idempotencyKey, fabricId, branchId, updates, reason } = req.body || {};
    if (!fabricId || typeof fabricId !== 'string') {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'fabricId is required.' });
    }
    if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'updates object is required.' });
    }
    const cleanReason = typeof reason === 'string' ? reason.trim() : '';
    if (cleanReason.length < 3) {
      return res.status(400).json({
        success: false,
        code: 'REASON_REQUIRED',
        error: 'A clear business reason (min 3 chars) is required for product pricing/cost changes.',
      });
    }
    const allowedFields = new Set([
      'retailPrice',
      'offerPrice',
      'wholesalePrice',
      'minWholesaleQty',
      'costPrice',
      'taxRatePercent',
      'discountType',
      'discountValue',
      'supplierId',
      'supplier',
      'sameBarcodeMultiPrice',
      'barcodePriceVariants',
      'colorSizeVariants',
    ]);
    const numericFields = new Set([
      'retailPrice',
      'offerPrice',
      'wholesalePrice',
      'minWholesaleQty',
      'costPrice',
      'taxRatePercent',
      'discountValue',
    ]);
    const patchKeys = Object.keys(updates).filter((k) => updates[k] !== undefined);
    if (patchKeys.length === 0) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'At least one pricing field is required.' });
    }
    for (const k of patchKeys) {
      if (!allowedFields.has(k)) {
        return res.status(400).json({
          success: false,
          code: 'DISALLOWED_PRICING_FIELD',
          error: `Field "${k}" cannot be updated via /api/erp/fabrics/pricing.`,
        });
      }
      if (numericFields.has(k)) {
        const n = Number(updates[k]);
        if (!Number.isFinite(n) || n < 0) {
          return res.status(400).json({
            success: false,
            code: 'INVALID_PRICE',
            error: `Field "${k}" must be a non-negative finite number.`,
          });
        }
      }
    }
    const key = String(idempotencyKey || `fp_${fabricId}_${Date.now()}`);
    await runMySqlErpTx(
      req,
      res,
      'price_override',
      String(branchId || '').trim(),
      key,
      'fabric_pricing_update',
      async (conn, session, overrideClaims) => {
        const allowedRoles = ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'accountant'];
        if (!allowedRoles.includes(session.role) && !overrideClaims) {
          throw new RedTeamSecurityError(
            'RBAC_FORBIDDEN',
            `Role "${session.role}" cannot modify authoritative fabric pricing/cost fields.`,
            403
          );
        }
        const [rows]: any = await conn.query(
          'SELECT * FROM `fabrics` WHERE id = ? LIMIT 1 FOR UPDATE',
          [fabricId]
        );
        const existing = rows?.[0];
        if (!existing) {
          throw new RedTeamSecurityError('NOT_FOUND', `Fabric "${fabricId}" not found.`, 404);
        }
        const liveBranch = String(existing.locationId || branchId || '').trim();
        if (liveBranch && !userHasBranchAccess(session, liveBranch)) {
          throw new RedTeamSecurityError(
            'BRANCH_SCOPE_DENIED',
            `Operator cannot update pricing for fabric "${fabricId}" belonging to branch "${liveBranch}".`,
            403
          );
        }
        const previousValue: Record<string, any> = {};
        const newValue: Record<string, any> = {};
        const setClauses: string[] = [];
        const params: any[] = [];
        for (const k of patchKeys) {
          previousValue[k] = existing[k] ?? null;
          const v = updates[k];
          newValue[k] = v;
          setClauses.push(`\`${k}\` = ?`);
          params.push(typeof v === 'object' && v !== null ? JSON.stringify(v) : v);
        }
        params.push(fabricId);
        await conn.query(`UPDATE \`fabrics\` SET ${setClauses.join(', ')} WHERE id = ?`, params);

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: liveBranch || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
            action: 'FABRIC_PRICING_UPDATED',
            targetEntity: 'fabrics',
            targetId: fabricId,
            previousValue,
            newValue,
            reason: cleanReason,
            approvedById: overrideClaims?.approverId,
            approvedByName: overrideClaims?.approverName,
            referenceTxId: key,
          })
        );
        return {
          docId: fabricId,
          extra: {
            previousValue,
            newValue,
            auditEventId: audit.id,
          },
        };
      }
    );
  });

  // POST /api/erp/transfers/dispatch (Atomic In-Transit Dispatch DR 1210 / CR 1200)
  app.post('/api/erp/transfers/dispatch', apiRateLimiter, async (req, res) => {
    const stn = req.body?.stn;
    const transferId = req.body?.transferId || stn?.id;
    const stnNumber = req.body?.stnNumber || stn?.stnNumber || stn?.transferNumber || transferId;
    const fromBranchId = req.body?.fromBranchId || stn?.fromLocationId || stn?.sourceLocationId;
    const toBranchId = req.body?.toBranchId || stn?.toLocationId || stn?.destinationLocationId;
    const items = req.body?.items || stn?.items;
    const { idempotencyKey, allowNegativeOverride } = req.body || {};

    if (!transferId || !fromBranchId || !toBranchId || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'transferId, fromBranchId, toBranchId, and non-empty items[] required.',
      });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'transfer_dispatch',
        fromBranchId,
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestoreTransferDispatch({
            db: fsDb,
            session,
            signingSecret,
            body: req.body || {},
            overrideToken,
          })
      );
      return;
    }
    await runMySqlErpTx(
      req,
      res,
      'transfer_dispatch',
      fromBranchId,
      idempotencyKey || `tr_out_${transferId}`,
      'stock_transfer_out',
      async (conn, session, overrideClaims) => {
        try {
          const [stnRows]: any = await conn.query(
            'SELECT status, inTransitDispatched FROM `stock_transfer_notes` WHERE id = ? LIMIT 1 FOR UPDATE',
            [transferId]
          );
          const existingStn = stnRows?.[0];
          if (existingStn) {
            if (existingStn.inTransitDispatched === 1 || existingStn.inTransitDispatched === true) {
              throw new Error(
                `ALREADY_DISPATCHED: Transfer ${stnNumber} has already been dispatched.`
              );
            }
            if (
              ['confirmed_received', 'received', 'cancelled'].includes(
                String(existingStn.status || '')
              )
            ) {
              throw new Error(
                `ALREADY_CLOSED: Transfer ${stnNumber} is in status "${existingStn.status}".`
              );
            }
          }
        } catch (err: any) {
          if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
        }

        const delta = createEmptyDelta();
        const storeAllowsNegative = await resolveStoreAllowsNegativeStock(conn);
        const allowNegative =
          storeAllowsNegative ||
          Boolean(
            allowNegativeOverride &&
              (rolePermitsAction(session.role, 'stock_adjustment') || overrideClaims)
          );

        let totalTransferCost = 0;
        const stampedItems: any[] = [];
        for (let idx = 0; idx < items.length; idx += 1) {
          const rawItem = items[idx];
          const norm = normalizeTransferLineItem(rawItem);
          const qty = Math.abs(norm.dispatchedQty);
          if (!norm.fabricId || qty <= 0) {
            stampedItems.push(rawItem);
            continue;
          }
          const mov = await applyStockMovementSql(conn, {
            fabricId: norm.fabricId,
            variantId: norm.variantId,
            branchId: fromBranchId,
            warehouseLocationId:
              rawItem.warehouseLocationId || getDefaultWarehouseId(fromBranchId, 'showroom'),
            deltaQty: -qty,
            deltaInTransit: qty,
            movementType: 'transfer_out',
            referenceDocType: 'stock_transfer',
            referenceDocId: transferId,
            referenceNumber: stnNumber,
            actorId: session.staffId,
            actorName: session.name || session.username,
            idempotencyKey: idempotencyKey || `tr_out_${transferId}`,
            lineIndex: idx,
            allowNegative,
          });
          mergeBalanceIntoDelta(delta, mov.balance);
          if (mov.movement) delta.newMovements.push(mov.movement);
          totalTransferCost = roundMoney(totalTransferCost + mov.totalCostImpact);
          stampedItems.push({ ...rawItem, unitCostPrice: mov.unitCostAtEvent });
        }

        let journalEntryId: string | undefined;
        if (totalTransferCost > 0) {
          const je = await insertJournalAndLinesSql(
            conn,
            buildStockTransferDispatchJournalInput({
              stnId: transferId,
              stnNumber,
              fromLocationId: fromBranchId,
              date: new Date().toISOString().slice(0, 10),
              totalTransferCost,
              createdBy: session.name || session.username,
            })
          );
          delta.newJournalEntries.push(je.entry);
          delta.newJournalLines.push(...je.lines);
          journalEntryId = je.journalEntryId;
        }

        const now = new Date().toISOString();
        const updatedStn = {
          ...(stn || {}),
          id: transferId,
          stnNumber,
          fromLocationId: fromBranchId,
          toLocationId: toBranchId,
          status: 'dispatched',
          inTransitDispatched: true,
          inTransitDispatchedAt: now,
          inTransitTotalCost: totalTransferCost,
          items: stampedItems,
        };

        try {
          await conn.query(
            'UPDATE `stock_transfer_notes` SET `status` = ?, `inTransitDispatched` = 1, `inTransitDispatchedAt` = ?, `inTransitTotalCost` = ?, `items` = ? WHERE `id` = ?',
            ['dispatched', now, totalTransferCost, JSON.stringify(stampedItems), transferId]
          );
        } catch (err: any) {
          if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
        }

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: fromBranchId,
            action: 'STN_DISPATCHED_IN_TRANSIT',
            targetEntity: 'stock_transfer_notes',
            targetId: transferId,
            newValue: { totalTransferCost, journalEntryId },
            referenceTxId: stnNumber,
          })
        );
        delta.newAuditEvents.push(audit);

        return {
          docId: transferId,
          extra: {
            updatedStn,
            totalTransferCost,
            stampedItems,
            journalEntryId,
            delta,
          },
        };
      }
    );
  });

  // POST /api/erp/transfers/receive (Atomic Receipt Confirmation, In-Transit Clear & Variance)
  app.post('/api/erp/transfers/receive', apiRateLimiter, async (req, res) => {
    const stn = req.body?.stn;
    const transferId = req.body?.transferId || stn?.id;
    const stnNumber = req.body?.stnNumber || stn?.stnNumber || stn?.transferNumber || transferId;
    const fromBranchId = req.body?.fromBranchId || stn?.fromLocationId || stn?.sourceLocationId;
    const toBranchId = req.body?.toBranchId || stn?.toLocationId || stn?.destinationLocationId;
    const verifiedItems = req.body?.verifiedItems;
    const items = req.body?.items || stn?.items;
    const { idempotencyKey } = req.body || {};

    const lineList = Array.isArray(items) && items.length > 0 ? items : verifiedItems;
    if (!transferId || !toBranchId || !Array.isArray(lineList) || lineList.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'transferId, toBranchId, and non-empty items[] required.',
      });
    }

    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'transfer_receive',
        toBranchId,
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestoreTransferReceipt({
            db: fsDb,
            session,
            signingSecret,
            body: req.body || {},
            overrideToken,
          })
      );
      return;
    }

    await runMySqlErpTx(
      req,
      res,
      'transfer_receive',
      toBranchId,
      idempotencyKey || `tr_in_${transferId}`,
      'stock_transfer_in',
      async (conn, session) => {
        let existingStnItems: any[] = Array.isArray(stn?.items) ? stn.items : [];
        let resolvedFromBranch = fromBranchId;
        try {
          const [stnRows]: any = await conn.query(
            'SELECT status, items, sourceLocationId FROM `stock_transfer_notes` WHERE id = ? LIMIT 1 FOR UPDATE',
            [transferId]
          );
          const row = stnRows?.[0];
          if (row) {
            if (['confirmed_received', 'received'].includes(String(row.status || ''))) {
              throw new Error(
                `ALREADY_RECEIVED: Transfer ${stnNumber} has already been confirmed received.`
              );
            }
            if (row.status === 'cancelled') {
              throw new Error(`ALREADY_CLOSED: Transfer ${stnNumber} was cancelled.`);
            }
            if (!resolvedFromBranch && row.sourceLocationId) {
              resolvedFromBranch = row.sourceLocationId;
            }
            const parsedItems =
              typeof row.items === 'string' ? JSON.parse(row.items) : row.items;
            if (Array.isArray(parsedItems) && parsedItems.length > 0) {
              existingStnItems = parsedItems;
            }
          }
        } catch (err: any) {
          if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
        }

        const delta = createEmptyDelta();
        let totalReceivedCost = 0;
        let totalDispatchedCost = 0;

        for (let idx = 0; idx < lineList.length; idx += 1) {
          const rawItem = lineList[idx];
          const srcMatch = existingStnItems.find(
            (s) =>
              s.fabricId === rawItem.fabricId &&
              (s.variantId || 'base') === (rawItem.variantId || 'base')
          );
          const norm = normalizeTransferLineItem(srcMatch || rawItem, verifiedItems);
          const dispatchedQty = Math.abs(norm.dispatchedQty);
          const receivedQty = Math.abs(norm.receivedQty);
          if (dispatchedQty <= 0) continue;

          if (receivedQty > dispatchedQty + 0.0001) {
            throw new Error(
              `OVER_RECEIPT_BLOCKED: Received quantity (${receivedQty}) exceeds dispatched (${dispatchedQty}) for ${norm.fabricId}.`
            );
          }

          let unitCost = Number(norm.unitCostPrice ?? rawItem.unitCost ?? rawItem.unitCostPrice ?? 0);
          if (resolvedFromBranch) {
            const whOut = getDefaultWarehouseId(resolvedFromBranch, 'showroom');
            const originBalId = `${norm.fabricId}__${norm.variantId}__${whOut}`;
            const [origRows]: any = await conn.query(
              'SELECT avgUnitCost, inTransitQty FROM `stock_balances` WHERE id = ? LIMIT 1 FOR UPDATE',
              [originBalId]
            );
            const origBal = origRows?.[0];
            if (!origBal) {
              throw new Error(
                `INSUFFICIENT_IN_TRANSIT: Origin in-transit balance not found for ${norm.fabricId} at ${resolvedFromBranch}. Dispatch must complete before receipt.`
              );
            }
            if (unitCost <= 0) {
              unitCost = Number(origBal.avgUnitCost || 0);
            }
            if (!Number.isFinite(unitCost) || unitCost <= 0) {
              throw new Error(
                `MISSING_COST_DATA: Missing positive dispatched unit cost for transfer ${stnNumber} SKU ${norm.fabricId}.`
              );
            }
            const clearMov = await applyStockMovementSql(conn, {
              fabricId: norm.fabricId,
              variantId: norm.variantId,
              branchId: resolvedFromBranch,
              warehouseLocationId: whOut,
              deltaQty: 0,
              deltaInTransit: -dispatchedQty,
              allowNegative: false,
              movementType: 'transfer_out',
              referenceDocType: 'stock_transfer_clear',
              referenceDocId: transferId,
              actorId: session.staffId,
              actorName: session.name || session.username,
              idempotencyKey: `${idempotencyKey || transferId}_clear`,
              lineIndex: idx,
            });
            mergeBalanceIntoDelta(delta, clearMov.balance);
          }

          totalDispatchedCost = roundMoney(totalDispatchedCost + dispatchedQty * unitCost);

          if (receivedQty > 0) {
            const mov = await applyStockMovementSql(conn, {
              fabricId: norm.fabricId,
              variantId: norm.variantId,
              branchId: toBranchId,
              warehouseLocationId:
                rawItem.warehouseLocationId || getDefaultWarehouseId(toBranchId, 'showroom'),
              deltaQty: receivedQty,
              unitCostIncoming: unitCost,
              movementType: 'transfer_in',
              referenceDocType: 'stock_transfer',
              referenceDocId: transferId,
              referenceNumber: stnNumber,
              actorId: session.staffId,
              actorName: session.name || session.username,
              idempotencyKey: idempotencyKey || `tr_in_${transferId}`,
              lineIndex: idx,
              allowUninitializedBalance: true,
            });
            mergeBalanceIntoDelta(delta, mov.balance);
            if (mov.movement) delta.newMovements.push(mov.movement);
            if (mov.costSnapshot) delta.newCostSnapshots.push(mov.costSnapshot);
            totalReceivedCost = roundMoney(totalReceivedCost + mov.totalCostImpact);
          }
        }

        const shortageLossCost = roundMoney(Math.max(0, totalDispatchedCost - totalReceivedCost));
        let journalEntryId: string | undefined;
        if (totalReceivedCost + shortageLossCost > 0) {
          const je = await insertJournalAndLinesSql(
            conn,
            buildStockTransferReceiptJournalInput({
              stnId: transferId,
              stnNumber,
              fromLocationId: resolvedFromBranch || toBranchId,
              toLocationId: toBranchId,
              date: new Date().toISOString().slice(0, 10),
              receivedCost: totalReceivedCost,
              shortageLossCost,
              createdBy: session.name || session.username,
            })
          );
          delta.newJournalEntries.push(je.entry);
          delta.newJournalLines.push(...je.lines);
          journalEntryId = je.journalEntryId;
        }

        const now = new Date().toISOString();
        const updatedStn = {
          ...(stn || {}),
          id: transferId,
          stnNumber,
          status: 'confirmed_received',
          receivedDate: now,
          receiptConfirmedAt: now,
        };

        try {
          await conn.query(
            'UPDATE `stock_transfer_notes` SET `status` = ?, `receiptConfirmedAt` = ? WHERE `id` = ?',
            ['confirmed_received', now, transferId]
          );
        } catch (err: any) {
          if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
        }

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: toBranchId,
            action: 'STN_RECEIPT_CONFIRMED',
            targetEntity: 'stock_transfer_notes',
            targetId: transferId,
            newValue: { totalReceivedCost, shortageLossCost, journalEntryId },
            referenceTxId: stnNumber,
          })
        );
        delta.newAuditEvents.push(audit);

        return {
          docId: transferId,
          extra: {
            updatedStn,
            totalReceivedCost,
            shortageLossCost,
            journalEntryId,
            delta,
          },
        };
      }
    );
  });

  // POST /api/erp/purchasing/grn
  app.post('/api/erp/purchasing/grn', apiRateLimiter, async (req, res) => {
    const { grn, idempotencyKey } = req.body || {};
    if (!grn?.id || !grn?.locationId || !Array.isArray(grn.items)) {
      return res
        .status(400)
        .json({ success: false, error: 'Valid GRN payload with items[] required.' });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'grn_receive',
        grn.locationId,
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestoreGrn({
            db: fsDb,
            session,
            signingSecret,
            body: req.body || {},
            overrideToken,
          })
      );
      return;
    }
    await runMySqlErpTx(
      req,
      res,
      'grn_receive',
      grn.locationId,
      idempotencyKey || `grn_${grn.id}`,
      'po_receive',
      async (conn, session) => {
        const delta = createEmptyDelta();
        try {
          const [existingGrn]: any = await conn.query(
            'SELECT `id` FROM `goods_received_notes` WHERE `id` = ? LIMIT 1 FOR UPDATE',
            [grn.id]
          );
          if (existingGrn?.[0]) {
            throw new Error(`DUPLICATE_GRN: GRN "${grn.id}" already exists.`);
          }
        } catch (err: any) {
          if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
        }
        let lockedPo: any = null;
        let poUnitCostMap = new Map<string, number>();
        if (grn.purchaseOrderId) {
          try {
            const [poRows]: any = await conn.query(
              'SELECT * FROM `inward_purchase_orders` WHERE id = ? LIMIT 1 FOR UPDATE',
              [grn.purchaseOrderId]
            );
            lockedPo = poRows?.[0] || null;
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
          }
          if (!lockedPo) {
            throw new RedTeamSecurityError(
              'PO_NOT_FOUND',
              `Referenced PO "${grn.purchaseOrderId}" does not exist.`,
              404
            );
          }
          poUnitCostMap = validateGrnAgainstAuthoritativePo({ grn, po: lockedPo });
        }

        let inventoryAmount = 0;
        const backstoreWh = grn.warehouseLocationId || getDefaultWarehouseId(grn.locationId, 'back_store');
        for (let idx = 0; idx < grn.items.length; idx += 1) {
          const norm = normalizeGrnLineItem(grn.items[idx]);
          if (!norm.fabricId || norm.acceptedMeters <= 0) continue;
          const rawLine = grn.items[idx];
          const poAuthCost =
            (rawLine?.poItemId && poUnitCostMap.get(String(rawLine.poItemId))) ||
            poUnitCostMap.get(norm.fabricId);
          const effectiveUnitCost = poAuthCost !== undefined && poAuthCost > 0 ? poAuthCost : norm.unitCostRate;
          const mov = await applyStockMovementSql(conn, {
            fabricId: norm.fabricId,
            variantId: norm.variantId,
            branchId: grn.locationId,
            warehouseLocationId: backstoreWh,
            deltaQty: norm.acceptedMeters,
            unitCostIncoming: effectiveUnitCost,
            movementType: 'purchase_receipt',
            referenceDocType: 'grn',
            referenceDocId: grn.id,
            referenceNumber: grn.grnNumber,
            actorId: session.staffId,
            actorName: session.name || session.username,
            idempotencyKey: idempotencyKey || `grn_${grn.id}`,
            lineIndex: idx,
            allowUninitializedBalance: true,
          });
          mergeBalanceIntoDelta(delta, mov.balance);
          if (mov.movement) delta.newMovements.push(mov.movement);
          if (mov.costSnapshot) delta.newCostSnapshots.push(mov.costSnapshot);
          inventoryAmount = roundMoney(inventoryAmount + mov.totalCostImpact);

          // Update fabric costPrice with latest weighted AVCO
          try {
            await conn.query('UPDATE `fabrics` SET `costPrice` = ? WHERE `id` = ?', [
              mov.balance.avgUnitCost,
              norm.fabricId,
            ]);
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
          }
        }

        const effectiveAmount = roundMoney(inventoryAmount);
        let journalEntryId: string | undefined;
        if (effectiveAmount > 0) {
          const je = await insertJournalAndLinesSql(
            conn,
            buildGrnJournalInput({
              grnId: grn.id,
              grnNumber: grn.grnNumber || grn.id,
              supplierId: grn.supplierId || '',
              supplierName: grn.supplierName || 'Supplier',
              locationId: grn.locationId,
              date: grn.date || grn.receivedDate || new Date().toISOString().slice(0, 10),
              acceptedAmount: effectiveAmount,
              createdBy: session.name || session.username,
            })
          );
          delta.newJournalEntries.push(je.entry);
          delta.newJournalLines.push(...je.lines);
          journalEntryId = je.journalEntryId;
        }

        await conn.query(
          'INSERT INTO `goods_received_notes` (`id`, `grnNumber`, `purchaseOrderId`, `poNumber`, `supplierId`, `supplierName`, `locationId`, `date`, `totalAcceptedAmount`, `status`, `items`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            grn.id,
            grn.grnNumber || grn.id,
            grn.purchaseOrderId || null,
            grn.poNumber || null,
            grn.supplierId || '',
            grn.supplierName || 'Supplier',
            grn.locationId,
            grn.date || grn.receivedDate || new Date().toISOString().slice(0, 10),
            effectiveAmount,
            grn.status || 'completed',
            JSON.stringify(grn.items || []),
          ]
        );

        let updatedPo: any = undefined;
        if (grn.purchaseOrderId && lockedPo) {
          const poItems: any[] =
            typeof lockedPo.items === 'string'
              ? JSON.parse(lockedPo.items)
              : lockedPo.items || [];
          let allReceived = true;
          let anyReceived = false;
          const updatedPoItems = poItems.map((pLine: any) => {
            const match = grn.items.find(
              (gi: any) =>
                (gi.poItemId && gi.poItemId === pLine.id) ||
                (gi.fabricIdTarget || gi.fabricId) === pLine.fabricId
            );
            const added = Number(match?.acceptedMeters ?? match?.acceptedQty ?? 0);
            const nextRec = roundQty(Number(pLine.receivedMeters ?? pLine.receivedQty ?? 0) + added);
            if (nextRec > 0) anyReceived = true;
            if (nextRec + 0.001 < Number(pLine.orderedMeters ?? pLine.orderedQty ?? 0)) {
              allReceived = false;
            }
            return { ...pLine, receivedMeters: nextRec, receivedQty: nextRec };
          });
          const nextPoStatus = allReceived
            ? 'fully_received'
            : anyReceived
            ? 'partially_received'
            : lockedPo.status;
          await conn.query(
            'UPDATE `inward_purchase_orders` SET `status` = ?, `items` = ? WHERE `id` = ?',
            [nextPoStatus, JSON.stringify(updatedPoItems), grn.purchaseOrderId]
          );
          updatedPo = { ...lockedPo, status: nextPoStatus, items: updatedPoItems };
        }

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: grn.locationId,
            action: 'GRN_RECEIVED',
            targetEntity: 'goods_received_notes',
            targetId: grn.id,
            newValue: { effectiveAmount, journalEntryId },
            referenceTxId: grn.grnNumber,
          })
        );
        delta.newAuditEvents.push(audit);

        return {
          docId: grn.id,
          extra: {
            grn,
            updatedPo,
            inventoryAmount: effectiveAmount,
            journalEntryId,
            delta,
          },
        };
      }
    );
  });

  // POST /api/erp/purchasing/invoice (3-Way Match + AP Control + Supplier Subledger)
  app.post('/api/erp/purchasing/invoice', apiRateLimiter, async (req, res) => {
    const { invoice: directInvoice, invoiceInput, existingCount, approveOverride, idempotencyKey } =
      req.body || {};
    const rawInv = directInvoice || invoiceInput;
    if (!rawInv?.locationId || !rawInv?.supplierId) {
      return res.status(400).json({
        success: false,
        error: 'Valid SupplierInvoice or invoiceInput payload required.',
      });
    }

    const invId = rawInv.id || `sinv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const invNum =
      rawInv.invoiceNumber ||
      `SINV-${new Date().getFullYear().toString().slice(-2)}-${String(
        Number(existingCount || 0) + 1
      ).padStart(4, '0')}`;

    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'supplier_payment',
        rawInv.locationId,
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestoreSupplierInvoice({
            db: fsDb,
            session,
            signingSecret,
            body: req.body || {},
            overrideToken,
          })
      );
      return;
    }

    await runMySqlErpTx(
      req,
      res,
      'supplier_payment',
      rawInv.locationId,
      idempotencyKey || `sinv_${invId}`,
      'supplier_invoice',
      async (conn, session, overrideClaims) => {
        const delta = createEmptyDelta();

        try {
          const [existingInv]: any = await conn.query(
            'SELECT `id` FROM `supplier_invoices` WHERE `id` = ? LIMIT 1 FOR UPDATE',
            [invId]
          );
          if (existingInv?.[0]) {
            throw new Error(`DUPLICATE_SUPPLIER_INVOICE: Supplier invoice "${invId}" already exists.`);
          }
        } catch (err: any) {
          if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
        }

        // Lock referenced PO and GRN BEFORE checking duplicate invoice (prevents concurrent double-invoicing)
        let poDoc: any = undefined;
        let grnDoc: any = undefined;
        if (rawInv.purchaseOrderId) {
          const [poRows]: any = await conn.query(
            'SELECT * FROM `inward_purchase_orders` WHERE id = ? LIMIT 1 FOR UPDATE',
            [rawInv.purchaseOrderId]
          );
          if (poRows?.[0]) {
            poDoc = {
              ...poRows[0],
              items:
                typeof poRows[0].items === 'string'
                  ? JSON.parse(poRows[0].items)
                  : poRows[0].items || [],
            };
          }
        }
        if (rawInv.grnId) {
          const [grnRows]: any = await conn.query(
            'SELECT * FROM `goods_received_notes` WHERE id = ? LIMIT 1 FOR UPDATE',
            [rawInv.grnId]
          );
          if (grnRows?.[0]) {
            grnDoc = {
              ...grnRows[0],
              items:
                typeof grnRows[0].items === 'string'
                  ? JSON.parse(grnRows[0].items)
                  : grnRows[0].items || [],
            };
          }
        }

        const verifiedTotals = validateSupplierInvoiceAgainstPoGrn({
          invoice: rawInv,
          po: poDoc,
          grn: grnDoc,
        });

        // Duplicate GRN invoice guard (serialized under the FOR UPDATE lock above)
        if (rawInv.grnId) {
          const [dupInv]: any = await conn.query(
            'SELECT id, invoiceNumber FROM `supplier_invoices` WHERE grnId = ? AND id <> ? AND status <> ? LIMIT 1 FOR UPDATE',
            [rawInv.grnId, invId, 'voided']
          );
          if (dupInv?.[0]) {
            throw new Error(
              `DUPLICATE_GRN_INVOICE: GRN ${rawInv.grnNumber || rawInv.grnId} has already been billed on Invoice ${dupInv[0].invoiceNumber}.`
            );
          }
        }

        const matchRes = evaluateThreeWayMatch({
          po: poDoc,
          grn: grnDoc,
          invoiceLines: rawInv.lines || [],
        });

        const hasOverrideApproval = Boolean(
          approveOverride && (rolePermitsAction(session.role, 'supplier_payment') || overrideClaims)
        );
        const finalMatchStatus = hasOverrideApproval ? 'approved_override' : matchRes.status;
        const finalInvStatus =
          finalMatchStatus === 'variance_hold' ? 'draft' : rawInv.status || 'posted';

        const finalInvoice: any = {
          ...rawInv,
          id: invId,
          invoiceNumber: invNum,
          subtotal: verifiedTotals.subtotal,
          taxTotal: verifiedTotals.taxTotal,
          grandTotal: verifiedTotals.grandTotal,
          threeWayMatchStatus: finalMatchStatus,
          matchVarianceAmount: matchRes.varianceAmount,
          matchNotes: matchRes.issues.join(' | '),
          status: finalInvStatus,
          paidAmount: Number(rawInv.paidAmount || 0),
          balanceDue: verifiedTotals.balanceDue,
          createdBy: session.name || session.username,
          createdAt: new Date().toISOString(),
        };

        let journalEntryId: string | undefined;
        if (finalInvoice.status === 'posted') {
          const je = await insertJournalAndLinesSql(
            conn,
            buildSupplierInvoiceJournalInput(finalInvoice, session.name || session.username)
          );
          delta.newJournalEntries.push(je.entry);
          delta.newJournalLines.push(...je.lines);
          journalEntryId = je.journalEntryId;
          finalInvoice.journalEntryId = je.journalEntryId;
        }

        await conn.query(
          'INSERT INTO `supplier_invoices` (`id`, `invoiceNumber`, `supplierBillNumber`, `supplierId`, `supplierName`, `purchaseOrderId`, `grnId`, `locationId`, `invoiceDate`, `dueDate`, `subtotal`, `taxTotal`, `grandTotal`, `paidAmount`, `balanceDue`, `threeWayMatchStatus`, `matchVarianceAmount`, `status`, `journalEntryId`, `lines`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            finalInvoice.id,
            finalInvoice.invoiceNumber,
            finalInvoice.supplierBillNumber || finalInvoice.invoiceNumber,
            finalInvoice.supplierId,
            finalInvoice.supplierName || 'Supplier',
            finalInvoice.purchaseOrderId || null,
            finalInvoice.grnId || null,
            finalInvoice.locationId,
            finalInvoice.invoiceDate,
            finalInvoice.dueDate,
            Number(finalInvoice.subtotal || 0),
            Number(finalInvoice.taxTotal || 0),
            Number(finalInvoice.grandTotal || 0),
            Number(finalInvoice.paidAmount || 0),
            Number(finalInvoice.balanceDue || 0),
            finalInvoice.threeWayMatchStatus,
            Number(finalInvoice.matchVarianceAmount || 0),
            finalInvoice.status,
            journalEntryId || null,
            JSON.stringify(finalInvoice.lines || []),
          ]
        );

        if (finalInvoice.status === 'posted' && finalInvoice.supplierId) {
          await conn.query(
            'UPDATE `suppliers` SET `totalPurchases` = COALESCE(`totalPurchases`, 0) + ?, `outstandingPayable` = COALESCE(`outstandingPayable`, 0) + ? WHERE `id` = ?',
            [
              Number(finalInvoice.grandTotal || 0),
              Number(finalInvoice.grandTotal || 0),
              finalInvoice.supplierId,
            ]
          );
        }

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: finalInvoice.locationId,
            action: 'SUPPLIER_INVOICE_POSTED',
            targetEntity: 'supplier_invoices',
            targetId: finalInvoice.id,
            newValue: {
              grandTotal: finalInvoice.grandTotal,
              threeWayMatchStatus: finalInvoice.threeWayMatchStatus,
              journalEntryId,
            },
            referenceTxId: finalInvoice.invoiceNumber,
          })
        );
        delta.newAuditEvents.push(audit);

        return {
          docId: finalInvoice.id,
          extra: {
            invoice: finalInvoice,
            journalEntryId,
            delta,
          },
        };
      }
    );
  });

  // POST /api/erp/purchasing/payment (AP Subledger + FIFO Allocation + Invoice Settlement)
  app.post('/api/erp/purchasing/payment', apiRateLimiter, async (req, res) => {
    const {
      paymentId,
      supplierId,
      supplierName,
      locationId,
      date,
      amount,
      paymentMethod,
      referenceNumber,
      allocations,
      txRecord,
      bankAccountId,
      cashTx,
      chequeRecord,
      idempotencyKey,
    } = req.body || {};

    const resolvedPayId = paymentId || txRecord?.id;
    if (
      !resolvedPayId ||
      !supplierId ||
      !locationId ||
      !Number.isFinite(Number(amount)) ||
      Number(amount) <= 0
    ) {
      return res
        .status(400)
        .json({ success: false, error: 'Valid supplier payment payload required.' });
    }

    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'supplier_payment',
        locationId,
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestoreSupplierPayment({
            db: fsDb,
            session,
            signingSecret,
            body: req.body || {},
            overrideToken,
          })
      );
      return;
    }

    await runMySqlErpTx(
      req,
      res,
      'supplier_payment',
      locationId,
      idempotencyKey || `spay_${resolvedPayId}`,
      'supplier_payment',
      async (conn, session) => {
        const delta = createEmptyDelta();
        const payAmt = validatePositiveMoneyAmount(amount, 'supplier payment amount');
        const payDate = (date || new Date().toISOString()).slice(0, 10);

        let authoritativeSupplierName = String(supplierName || 'Supplier');
        try {
          const [supRows]: any = await conn.query(
            'SELECT id, name, paidAmount, outstandingPayable FROM `suppliers` WHERE id = ? LIMIT 1 FOR UPDATE',
            [supplierId]
          );
          if (supRows?.[0]?.name) {
            authoritativeSupplierName = String(supRows[0].name);
          }
        } catch (err: any) {
          if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
        }

        const je = await insertJournalAndLinesSql(
          conn,
          buildSupplierPaymentJournalInput({
            txId: resolvedPayId,
            supplierId,
            supplierName: authoritativeSupplierName,
            locationId,
            date: payDate,
            amount: payAmt,
            paymentMethod: paymentMethod || 'bank_transfer',
            referenceNumber,
            createdBy: session.name || session.username,
          })
        );
        delta.newJournalEntries.push(je.entry);
        delta.newJournalLines.push(...je.lines);

        // Lock open invoices on server to allocate authoritatively if allocations wasn't passed or to update them
        const [invRows]: any = await conn.query(
          'SELECT * FROM `supplier_invoices` WHERE supplierId = ? AND status <> ? AND status <> ? FOR UPDATE',
          [supplierId, 'voided', 'paid']
        );
        const liveInvoices = (invRows || []).map((r: any) => ({
          ...r,
          lines: typeof r.lines === 'string' ? JSON.parse(r.lines) : r.lines || [],
        }));
        const branchScopedInvoices = liveInvoices.filter(
          (inv: any) => !inv.locationId || userHasBranchAccess(session, String(inv.locationId))
        );

        const allocRes =
          Array.isArray(allocations) && allocations.length > 0
            ? validateSupplierAllocationsAgainstLiveInvoices({
                rawAllocations: allocations,
                liveInvoices,
                supplierId: String(supplierId),
                paymentId: String(resolvedPayId),
                paymentAmount: payAmt,
                payDate,
                actorName: session.name || session.username,
                isBranchAllowed: (b) => userHasBranchAccess(session, b),
              })
            : allocatePaymentAcrossSupplierInvoices({
                paymentTransactionId: resolvedPayId,
                supplierId,
                paymentAmount: payAmt,
                invoices: branchScopedInvoices,
                allocatedDate: payDate,
                createdBy: session.name || session.username,
              });

        for (const alloc of allocRes.allocations) {
          if (Number(alloc.allocatedAmount || 0) <= 0) continue;
          await insertPaymentAllocationStrictSql(conn, {
            id: alloc.id,
            paymentTransactionId: resolvedPayId,
            supplierInvoiceId: alloc.supplierInvoiceId,
            supplierId,
            allocatedAmount: alloc.allocatedAmount,
            allocatedDate: payDate,
            createdBy: alloc.createdBy,
          });
        }

        for (const inv of allocRes.updatedInvoices) {
          await conn.query(
            'UPDATE `supplier_invoices` SET `paidAmount` = ?, `balanceDue` = ?, `status` = ? WHERE `id` = ? AND `supplierId` = ?',
            [inv.paidAmount, inv.balanceDue, inv.status, inv.id, supplierId]
          );
        }

        await conn.query(
          'UPDATE `suppliers` SET `paidAmount` = COALESCE(`paidAmount`, 0) + ?, `outstandingPayable` = GREATEST(0, COALESCE(`outstandingPayable`, 0) - ?) WHERE `id` = ?',
          [payAmt, payAmt, supplierId]
        );

        await insertSupplierTransactionStrictSql(conn, {
          id: String(txRecord?.id || resolvedPayId),
          supplierId: String(supplierId),
          locationId: String(locationId),
          type: 'payment',
          amount: payAmt,
          paymentMethod: paymentMethod || 'bank_transfer',
          referenceNumber,
          date: payDate,
          createdBy: session.name || session.username,
        });
        if (bankAccountId) {
          await updateBankBalanceScopedSql(conn, {
            bankAccountId: String(bankAccountId),
            branchId: String(locationId),
            deltaAmount: -payAmt,
          });
        }
        if ((paymentMethod || 'bank_transfer') === 'cash') {
          await recordCashMovementSql(conn, {
            id: cashTx?.id ? String(cashTx.id) : `ctx_spay_${resolvedPayId}`,
            locationId: String(locationId),
            type: 'cash_out',
            category: 'supplier_payment',
            amount: payAmt,
            description: `Supplier Payment ${referenceNumber || resolvedPayId}`,
            referenceId: String(resolvedPayId),
            paymentMode: 'cash',
            performedBy: session.name || session.username,
            operatorId: session.staffId,
            date: payDate,
          });
        }
        if (chequeRecord) {
          await upsertUniqueChequeSql(
            conn,
            buildServerVerifiedChequeRecord({
              rawCheque: chequeRecord,
              authoritativeAmount: payAmt,
              locationId: String(locationId),
              partyId: String(supplierId),
              partyName: String(supplierName || 'Supplier'),
              expectedType: 'issued',
            })
          );
        }

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: locationId,
            action: 'SUPPLIER_PAYMENT_POSTED',
            targetEntity: 'suppliers',
            targetId: supplierId,
            newValue: { amount: payAmt, paymentMethod, journalEntryId: je.journalEntryId },
            referenceTxId: referenceNumber || resolvedPayId,
          })
        );
        delta.newAuditEvents.push(audit);

        return {
          docId: resolvedPayId,
          extra: {
            updatedInvoices: allocRes.updatedInvoices,
            newAllocations: allocRes.allocations,
            journalEntryId: je.journalEntryId,
            delta,
          },
        };
      }
    );
  });

  // POST /api/erp/tailoring/consume
  app.post('/api/erp/tailoring/consume', apiRateLimiter, async (req, res) => {
    const orderObj = req.body?.order;
    const orderId = req.body?.orderId || orderObj?.id;
    const normCons = normalizeTailoringOrderConsumption(orderObj || req.body);
    const fabricId = req.body?.fabricId || normCons.fabricId;
    const variantId = req.body?.variantId || normCons.variantId || 'base';
    const branchId = req.body?.branchId || orderObj?.locationId;
    const metersConsumed = Number(req.body?.metersConsumed ?? normCons.meters);
    const warehouseLocationId =
      req.body?.warehouseLocationId || getDefaultWarehouseId(branchId, 'showroom');
    const { idempotencyKey, allowNegativeOverride } = req.body || {};

    if (!orderId || !fabricId || !branchId || !Number.isFinite(metersConsumed) || metersConsumed <= 0) {
      return res.status(400).json({
        success: false,
        error: 'orderId, fabricId, branchId, and positive metersConsumed required.',
      });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'tailoring_consume',
        branchId,
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestoreTailoringConsume({
            db: fsDb,
            session,
            signingSecret,
            body: req.body || {},
            overrideToken,
          })
      );
      return;
    }
    await runMySqlErpTx(
      req,
      res,
      'tailoring_consume',
      branchId,
      idempotencyKey || `tail_${orderId}_${fabricId}`,
      'tailoring_consumption',
      async (conn, session, overrideClaims) => {
        const delta = createEmptyDelta();

        // Lock and verify authoritative tailoring order BEFORE consuming stock
        const [tlrRows]: any = await conn.query(
          'SELECT * FROM `tailoring_orders` WHERE `id` = ? LIMIT 1 FOR UPDATE',
          [orderId]
        );
        const liveOrder = tlrRows?.[0];
        if (!liveOrder) {
          throw new RedTeamSecurityError(
            'TAILORING_ORDER_NOT_FOUND',
            `Tailoring order "${orderId}" does not exist.`,
            404
          );
        }
        if (liveOrder.locationId && !userHasBranchAccess(session, String(liveOrder.locationId))) {
          throw new RedTeamSecurityError(
            'BRANCH_SCOPE_DENIED',
            `Tailoring order "${orderId}" belongs to branch "${liveOrder.locationId}".`,
            403
          );
        }
        const liveBranchId = String(liveOrder.locationId || branchId);
        if (liveOrder.materialConsumedMovementId) {
          throw new RedTeamSecurityError(
            'TAILORING_ALREADY_CONSUMED',
            `Tailoring order "${orderId}" has already consumed fabric (movement "${liveOrder.materialConsumedMovementId}").`,
            409
          );
        }
        const expectedFabricId = String(liveOrder.linkedFabricId || '').trim();
        if (expectedFabricId && expectedFabricId !== String(fabricId).trim()) {
          throw new RedTeamSecurityError(
            'MATERIAL_NOT_IN_ORDER',
            `Fabric "${fabricId}" does not match tailoring order "${orderId}" assigned fabric "${expectedFabricId}".`,
            400
          );
        }
        const maxOrderMeters = Number(liveOrder.fabricMetersConsumed ?? liveOrder.metersConsumed ?? 0);
        if (maxOrderMeters > 0 && Number(metersConsumed) > maxOrderMeters + 0.0001) {
          throw new RedTeamSecurityError(
            'INVALID_QUANTITY',
            `Requested consumption (${metersConsumed}) exceeds order allocation (${maxOrderMeters}) on "${orderId}".`,
            400
          );
        }
        const safeMeters = maxOrderMeters > 0 ? Math.min(Number(metersConsumed), maxOrderMeters) : Number(metersConsumed);

        const storeAllowsNegative = await resolveStoreAllowsNegativeStock(conn);
        const allowNegative =
          storeAllowsNegative ||
          Boolean(
            allowNegativeOverride &&
              (rolePermitsAction(session.role, 'stock_adjustment') || overrideClaims)
          );
        const mov = await applyStockMovementSql(conn, {
          fabricId,
          variantId,
          branchId: liveBranchId,
          warehouseLocationId,
          deltaQty: -Math.abs(safeMeters),
          movementType: 'tailoring_consumption',
          referenceDocType: 'tailoring_order',
          referenceDocId: orderId,
          referenceNumber: liveOrder.orderNumber || orderId,
          actorId: session.staffId,
          actorName: session.name || session.username,
          idempotencyKey: idempotencyKey || `tail_${orderId}`,
          allowNegative,
        });
        mergeBalanceIntoDelta(delta, mov.balance);
        if (mov.movement) delta.newMovements.push(mov.movement);

        const je = await insertJournalAndLinesSql(
          conn,
          buildTailoringConsumptionJournalInput({
            order: {
              id: orderId,
              orderNumber: liveOrder.orderNumber || orderId,
              locationId: liveBranchId,
              bookingDate: liveOrder.bookingDate || new Date().toISOString(),
            } as any,
            materialCost: mov.totalCostImpact,
            createdBy: session.name || session.username,
          })
        );
        delta.newJournalEntries.push(je.entry);
        delta.newJournalLines.push(...je.lines);

        const updatedOrder = {
          ...liveOrder,
          actualMaterialCost: mov.totalCostImpact,
          materialUnitCostAtConsumption: mov.unitCostAtEvent,
          materialConsumedMovementId: mov.movement?.id,
        };
        await conn.query(
          'UPDATE `tailoring_orders` SET `actualMaterialCost` = ?, `materialUnitCostAtConsumption` = ?, `materialConsumedMovementId` = ? WHERE `id` = ?',
          [
            mov.totalCostImpact,
            mov.unitCostAtEvent,
            mov.movement?.id || null,
            orderId,
          ]
        );

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId,
            action: 'TAILORING_FABRIC_CONSUMED',
            targetEntity: 'tailoring_orders',
            targetId: orderId,
            newValue: {
              fabricId,
              meters: Number(metersConsumed),
              actualMaterialCost: mov.totalCostImpact,
              journalEntryId: je.journalEntryId,
            },
            referenceTxId: orderObj?.orderNumber || orderId,
          })
        );
        delta.newAuditEvents.push(audit);

        return {
          docId: orderId,
          extra: {
            updatedOrder,
            actualMaterialCost: mov.totalCostImpact,
            unitCostAtEvent: mov.unitCostAtEvent,
            journalEntryId: je.journalEntryId,
            delta,
          },
        };
      }
    );
  });

  // POST /api/erp/cash/expense
  app.post('/api/erp/cash/expense', apiRateLimiter, async (req, res) => {
    const { cashTx, activeShift, bankAccountId, idempotencyKey } = req.body || {};
    if (!cashTx?.id || !cashTx?.locationId || !Number.isFinite(Number(cashTx.amount))) {
      return res.status(400).json({
        success: false,
        error: 'Valid cashTx payload with locationId and amount required.',
      });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'cash_operation',
        cashTx.locationId,
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestoreCashExpense({
            db: fsDb,
            session,
            signingSecret,
            body: req.body || {},
            overrideToken,
          })
      );
      return;
    }
    await runMySqlErpTx(
      req,
      res,
      'cash_operation',
      cashTx.locationId,
      idempotencyKey || `cash_exp_${cashTx.id}`,
      'cash_transaction',
      async (conn, session, overrideClaims) => {
        const safeCashTx = validateAndSanitizeCashTx(
          cashTx,
          session.staffId,
          session.name || session.username
        );
        if (
          session.role === 'cashier' &&
          safeCashTx.type === 'cash_out' &&
          safeCashTx.category !== 'sale' &&
          safeCashTx.amount > CASHIER_MAX_CASH_OUT_WITHOUT_OVERRIDE &&
          !overrideClaims
        ) {
          throw new RedTeamSecurityError(
            'CASHIER_CASHOUT_OVERRIDE_REQUIRED',
            'Cashier cash-out expenses require manager override authorization.',
            403
          );
        }
        const delta = createEmptyDelta();
        let journalEntryId: string | undefined;

        if (
          safeCashTx.type === 'cash_out' &&
          safeCashTx.category !== 'sale' &&
          safeCashTx.category !== 'supplier_payment'
        ) {
          const je = await insertJournalAndLinesSql(
            conn,
            buildCashExpenseJournalInput(safeCashTx, session.name || session.username)
          );
          delta.newJournalEntries.push(je.entry);
          delta.newJournalLines.push(...je.lines);
          journalEntryId = je.journalEntryId;
        }

        const resolvedShiftId = activeShift?.id
          ? String(activeShift.id).trim()
          : (safeCashTx as any).shiftId
            ? String((safeCashTx as any).shiftId).trim()
            : '';

        if (resolvedShiftId) {
          await updateShiftNonSaleCashSql(conn, {
            shiftId: resolvedShiftId,
            locationId: safeCashTx.locationId,
            cashExpensesDelta:
              (safeCashTx as any).fromType !== 'bank' && safeCashTx.type === 'cash_out'
                ? safeCashTx.amount
                : 0,
            nonSaleCashInDelta:
              (safeCashTx as any).fromType !== 'bank' && safeCashTx.type === 'cash_in'
                ? safeCashTx.amount
                : 0,
          });
        }

        await recordCashMovementSql(conn, {
          id: safeCashTx.id,
          locationId: safeCashTx.locationId,
          shiftId: resolvedShiftId || null,
          type: safeCashTx.type,
          category: safeCashTx.category || 'expense',
          amount: safeCashTx.amount,
          description: safeCashTx.description,
          referenceId: (safeCashTx as any).referenceId || null,
          paymentMode: (safeCashTx as any).paymentMode || 'cash',
          performedBy: session.name || session.username,
          operatorId: session.staffId,
          date: safeCashTx.date,
        });
        if (bankAccountId) {
          const bDelta = safeCashTx.type === 'cash_out' ? -safeCashTx.amount : safeCashTx.amount;
          await updateBankBalanceScopedSql(conn, {
            bankAccountId: String(bankAccountId),
            branchId: safeCashTx.locationId,
            deltaAmount: bDelta,
          });
        }

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: safeCashTx.locationId,
            action: 'CASH_EXPENSE_POSTED',
            targetEntity: 'cash_transactions',
            targetId: safeCashTx.id,
            newValue: {
              amount: safeCashTx.amount,
              type: safeCashTx.type,
              category: safeCashTx.category,
              journalEntryId,
            },
          })
        );
        delta.newAuditEvents.push(audit);

        return { docId: safeCashTx.id, extra: { cashTx: safeCashTx, journalEntryId, delta } };
      }
    );
  });

  // POST /api/erp/cheques/status
  app.post('/api/erp/cheques/status', apiRateLimiter, async (req, res) => {
    const { cheque, chequeId: rawChequeId, newStatus, bankAccountId, idempotencyKey } = req.body || {};
    const resolvedChequeId = String(rawChequeId || cheque?.id || '').trim();
    if (!resolvedChequeId || !newStatus) {
      return res
        .status(400)
        .json({ success: false, error: 'chequeId and newStatus are required.' });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'cash_operation',
        '',
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestoreChequeStatus({
            db: fsDb,
            session,
            signingSecret,
            body: { ...req.body, chequeId: resolvedChequeId },
            overrideToken,
          })
      );
      return;
    }
    await runMySqlErpTx(
      req,
      res,
      'cash_operation',
      '',
      idempotencyKey || `chq_${resolvedChequeId}_${newStatus}`,
      'cheque_clearing',
      async (conn, session) => {
        if (newStatus !== 'cleared' && newStatus !== 'bounced' && newStatus !== 'deposited') {
          throw new RedTeamSecurityError('INVALID_CHEQUE_STATUS', `Unsupported cheque status "${newStatus}".`, 400);
        }

        const [chqRows]: any = await conn.query(
          'SELECT * FROM `cheques` WHERE id = ? LIMIT 1 FOR UPDATE',
          [resolvedChequeId]
        );
        const liveChq = chqRows?.[0];
        if (!liveChq) {
          throw new RedTeamSecurityError(
            'CHEQUE_NOT_FOUND',
            `Cheque "${resolvedChequeId}" does not exist in the authoritative database.`,
            404
          );
        }
        if (liveChq.locationId && !userHasBranchAccess(session, String(liveChq.locationId))) {
          throw new RedTeamSecurityError(
            'BRANCH_SCOPE_DENIED',
            `Cheque "${liveChq.id}" belongs to branch "${liveChq.locationId}".`,
            403
          );
        }
        const currentStatus = String(liveChq.status || 'pending');
        if (currentStatus === 'cleared' || currentStatus === 'bounced' || currentStatus === 'cancelled') {
          throw new Error(
            `ALREADY_FINALIZED: Cheque #${liveChq.chequeNumber} is already finalized as "${currentStatus}".`
          );
        }
        const allowedNext: Record<string, Set<string>> = {
          pending: new Set(['deposited', 'cleared', 'bounced']),
          deposited: new Set(['cleared', 'bounced']),
        };
        const permittedSet = allowedNext[currentStatus];
        if (permittedSet && !permittedSet.has(String(newStatus))) {
          throw new RedTeamSecurityError(
            'INVALID_CHEQUE_TRANSITION',
            `Cannot transition cheque #${liveChq.chequeNumber} from "${currentStatus}" to "${newStatus}".`,
            409
          );
        }

        const delta = createEmptyDelta();
        let journalEntryId: string | undefined;
        const amt = validatePositiveMoneyAmount(liveChq.amount, 'cheque.amount');
        const isIssued = liveChq.type === 'issued';
        const chqLocationId = String(liveChq.locationId || '');
        const chqPartyId = liveChq.partyId ? String(liveChq.partyId) : '';
        const chqNumber = String(liveChq.chequeNumber || liveChq.id);

        if ((newStatus === 'cleared' || newStatus === 'bounced') && amt > 0) {
          const je = await insertJournalAndLinesSql(conn, {
            postingDate: new Date().toISOString().slice(0, 10),
            locationId: chqLocationId,
            sourceModule: newStatus === 'cleared' ? 'cheque_clear' : 'cheque_bounce',
            sourceDocumentId: liveChq.id,
            sourceReference: chqNumber,
            description: `Cheque ${chqNumber} ${newStatus}`,
            idempotencyKey: `je_chq_${liveChq.id}_${newStatus}`,
            createdBy: session.name || session.username,
            lines:
              newStatus === 'cleared'
                ? isIssued
                  ? [
                      {
                        controlType: 'cheque_clearing',
                        debit: amt,
                        locationId: chqLocationId,
                        memo: `Issued cheque cleared ${chqNumber}`,
                      },
                      {
                        controlType: 'bank',
                        credit: amt,
                        locationId: chqLocationId,
                        memo: `Issued cheque cleared ${chqNumber}`,
                      },
                    ]
                  : [
                      {
                        controlType: 'bank',
                        debit: amt,
                        locationId: chqLocationId,
                        memo: `Cheque cleared ${chqNumber}`,
                      },
                      {
                        controlType: 'cheque_clearing',
                        credit: amt,
                        locationId: chqLocationId,
                        memo: `Cheque cleared ${chqNumber}`,
                      },
                    ]
                : isIssued
                ? [
                    {
                      controlType: 'cheque_clearing',
                      debit: amt,
                      locationId: chqLocationId,
                      memo: `Issued cheque bounced ${chqNumber}`,
                    },
                    {
                      controlType: 'ap',
                      credit: amt,
                      locationId: chqLocationId,
                      partyType: 'supplier',
                      partyId: chqPartyId,
                      memo: `AP reinstated ${chqNumber}`,
                    },
                  ]
                : [
                    {
                      controlType: 'ar',
                      debit: amt,
                      locationId: chqLocationId,
                      partyType: 'customer',
                      partyId: chqPartyId,
                      memo: `Cheque bounced ${chqNumber}`,
                    },
                    {
                      controlType: 'cheque_clearing',
                      credit: amt,
                      locationId: chqLocationId,
                      memo: `Cheque bounced ${chqNumber}`,
                    },
                  ],
          });
          delta.newJournalEntries.push(je.entry);
          delta.newJournalLines.push(...je.lines);
          journalEntryId = je.journalEntryId;
        }

        const nextCheque = { ...liveChq, status: newStatus };
        await conn.query('UPDATE `cheques` SET `status` = ? WHERE `id` = ?', [
          newStatus,
          liveChq.id,
        ]);

        if (newStatus === 'cleared' && bankAccountId && amt > 0) {
          await updateBankBalanceScopedSql(conn, {
            bankAccountId: String(bankAccountId),
            branchId: chqLocationId,
            deltaAmount: isIssued ? -amt : amt,
          });
        }

        if (newStatus === 'bounced' && amt > 0 && chqPartyId) {
          if (isIssued) {
            try {
              await conn.query(
                'UPDATE `suppliers` SET `outstandingPayable` = COALESCE(`outstandingPayable`, 0) + ? WHERE `id` = ?',
                [amt, chqPartyId]
              );
            } catch (err: any) {
              if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
            }
          } else {
            try {
              await conn.query(
                'UPDATE `customers` SET `outstandingBalance` = COALESCE(`outstandingBalance`, 0) + ? WHERE `id` = ?',
                [amt, chqPartyId]
              );
            } catch (err: any) {
              if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
            }
            try {
              await conn.query(
                'UPDATE `customer_credit_accounts` SET `outstandingBalance` = COALESCE(`outstandingBalance`, 0) + ? WHERE `customerId` = ?',
                [amt, chqPartyId]
              );
            } catch (err: any) {
              if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
            }
          }
        }

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: chqLocationId,
            action: `CHEQUE_${String(newStatus).toUpperCase()}`,
            targetEntity: 'cheques',
            targetId: liveChq.id,
            newValue: { chequeNumber: chqNumber, amount: amt, journalEntryId },
            referenceTxId: chqNumber,
          })
        );
        delta.newAuditEvents.push(audit);

        return {
          docId: liveChq.id,
          extra: {
            updatedCheque: nextCheque,
            journalEntryId,
            status: newStatus,
            delta,
          },
        };
      }
    );
  });

  app.post('/api/erp/accounting/journal', apiRateLimiter, async (req, res) => {
    const { entry, idempotencyKey } = req.body || {};
    if (!entry?.locationId || !Array.isArray(entry?.lines)) {
      return res.status(400).json({
        success: false,
        error: 'Valid balanced journal entry with lines[] required.',
      });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'journal_post',
        entry.locationId,
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestoreManualJournal({
            db: fsDb,
            session,
            signingSecret,
            body: req.body || {},
            overrideToken,
          })
      );
      return;
    }
    await runMySqlErpTx(
      req,
      res,
      'journal_post',
      entry.locationId,
      idempotencyKey || entry.idempotencyKey || `man_je_${Date.now()}`,
      'manual_journal',
      async (conn, session) => {
        const headerBranch = String(entry.locationId || '').trim();
        for (let lineIdx = 0; lineIdx < (entry.lines || []).length; lineIdx += 1) {
          const line = entry.lines[lineIdx];
          if (line && Object.prototype.hasOwnProperty.call(line, 'locationId') && line.locationId !== undefined) {
            if (typeof line.locationId !== 'string' || !line.locationId.trim()) {
              throw new RedTeamSecurityError(
                'JOURNAL_BRANCH_DENIED',
                `Journal line #${lineIdx + 1} has missing, null, or blank locationId.`,
                400
              );
            }
          }
          const lineBranch =
            line?.locationId !== undefined ? String(line.locationId).trim() : headerBranch;
          if (!userHasBranchAccess(session, lineBranch)) {
            throw new RedTeamSecurityError(
              'JOURNAL_BRANCH_DENIED',
              `Journal line #${lineIdx + 1} targets unauthorized branch "${lineBranch}".`,
              403
            );
          }
          if (lineBranch !== headerBranch) {
            throw new RedTeamSecurityError(
              'MIXED_BRANCH_JOURNAL_DENIED',
              `Journal line #${lineIdx + 1} branch "${lineBranch}" does not match entry header branch "${headerBranch}".`,
              403
            );
          }
        }
        const delta = createEmptyDelta();
        const je = await insertJournalAndLinesSql(conn, {
          ...entry,
          createdBy: session.name || session.username,
          idempotencyKey:
            idempotencyKey || entry.idempotencyKey || `man_je_${Date.now()}`,
        });
        delta.newJournalEntries.push(je.entry);
        delta.newJournalLines.push(...je.lines);
        return {
          docId: je.journalEntryId,
          extra: { ...je, delta },
        };
      }
    );
  });

  app.post('/api/erp/accounting/close-period', apiRateLimiter, async (req, res) => {
    const { fiscalPeriod, locationId, idempotencyKey } = req.body || {};
    if (!fiscalPeriod?.id || !locationId) {
      return res
        .status(400)
        .json({ success: false, error: 'fiscalPeriod and locationId required.' });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'period_close',
        locationId,
        ({ db: fsDb, session, overrideToken }) =>
          executeAdminFirestorePeriodClose({
            db: fsDb,
            session,
            signingSecret,
            body: req.body || {},
            overrideToken,
          })
      );
      return;
    }
    await runMySqlErpTx(
      req,
      res,
      'period_close',
      locationId,
      idempotencyKey || `close_${fiscalPeriod.id}`,
      'period_close',
      async (conn, session) => {
        // Lock fiscal period BEFORE reading journal entries/lines so concurrent postings
        // either finish before this close (and are included in closing profit) or block and see status='closed'.
        const [fpRows]: any = await conn.query(
          'SELECT `id`, `status` FROM `fiscal_periods` WHERE `id` = ? LIMIT 1 FOR UPDATE',
          [fiscalPeriod.id]
        );
        if (fpRows?.[0]?.status === 'closed') {
          throw new Error(`FISCAL_PERIOD_ALREADY_CLOSED: Fiscal period "${fiscalPeriod.id}" is already closed.`);
        }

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
        let closingEntry: JournalEntry | undefined;
        let closingLines: JournalLine[] = [];
        if (closingResult.journalInput) {
          const je = await insertJournalAndLinesSql(conn, closingResult.journalInput);
          closingJournalEntryId = je.journalEntryId;
          closingEntry = je.entry;
          closingLines = je.lines;
        }

        const nowIso = new Date().toISOString();
        const closedBy = session.name || session.username;
        if (fpRows?.[0]) {
          await conn.query(
            'UPDATE `fiscal_periods` SET `status` = ?, `closedAt` = ?, `closedBy` = ?, `closingJournalEntryId` = ? WHERE `id` = ?',
            ['closed', nowIso, closedBy, closingJournalEntryId, fiscalPeriod.id]
          );
        } else {
          await conn.query(
            'INSERT INTO `fiscal_periods` (`id`, `code`, `name`, `startDate`, `endDate`, `status`, `closedAt`, `closedBy`, `closingJournalEntryId`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
              fiscalPeriod.id,
              fiscalPeriod.code,
              fiscalPeriod.name,
              fiscalPeriod.startDate,
              fiscalPeriod.endDate,
              'closed',
              nowIso,
              closedBy,
              closingJournalEntryId,
            ]
          );
        }

        const closedPeriod = {
          ...fiscalPeriod,
          status: 'closed',
          closedAt: nowIso,
          closedBy,
          ...(closingJournalEntryId ? { closingJournalEntryId } : {}),
        };

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: closedBy,
            actorRole: session.role,
            branchId: locationId,
            action: 'FISCAL_PERIOD_CLOSED',
            targetEntity: 'fiscal_periods',
            targetId: fiscalPeriod.id,
            newValue: {
              code: fiscalPeriod.code,
              netProfitClosed: closingResult.netProfitClosed,
              closingJournalEntryId,
            },
            referenceTxId: fiscalPeriod.code,
          })
        );

        const delta = createEmptyDelta();
        if (closingEntry) delta.newJournalEntries.push(closingEntry);
        if (closingLines.length > 0) delta.newJournalLines.push(...closingLines);
        delta.newAuditEvents.push(audit);

        return {
          docId: fiscalPeriod.id,
          extra: {
            closedPeriod,
            closingEntry,
            closingLines,
            closingJournalEntryId,
            netProfitClosed: closingResult.netProfitClosed,
            delta,
          },
        };
      }
    );
  });

  // POST /api/erp/audit/event (Immutable Audit Event via Server)
  app.post('/api/erp/audit/event', apiRateLimiter, async (req, res) => {
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    const session = extractErpSessionFromRequest(req, signingSecret);
    if (!session) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'Verified ERP staff session required.',
      });
    }
    const { auditEvent } = req.body || {};
    if (!auditEvent?.id) {
      return res.status(400).json({ success: false, error: 'auditEvent with id required.' });
    }

    if (provider === 'firestore') {
      try {
        const fsDb = getFirestoreDb();
        const liveStaff = await resolveFirestoreLiveStaff(fsDb, session.staffId);
        if (!liveStaff) {
          return res.status(403).json({
            success: false,
            code: 'ACCOUNT_INVALID_OR_DEACTIVATED',
            error: 'Staff account deactivated or missing.',
          });
        }
        if (Number(session.sessionVersion ?? 1) !== liveStaff.sessionVersion) {
          return res.status(401).json({
            success: false,
            code: 'SESSION_REVOKED',
            error: 'Session has been invalidated. Please sign in again.',
          });
        }
        const out = await executeAdminFirestoreAuditEvent({
          db: fsDb,
          session: { ...session, role: liveStaff.role, assignedLocationId: liveStaff.assignedLocationId },
          auditEvent,
        });
        return res.json({ success: true, ...out });
      } catch (err: any) {
        if (isFirestoreAdminPermissionError(err)) {
          return res.status(503).json({
            success: false,
            code: 'FIRESTORE_ADMIN_IAM_REQUIRED',
            error: 'Backend Firestore access requires Cloud IAM permission (roles/datastore.user).',
          });
        }
        return res.status(400).json({
          success: false,
          error: sanitizeServerErrorMessage(err, 'Audit event write failed.'),
        });
      }
    }

    const cfg = resolveEffectiveMysqlConfig(req, res, session.role);
    if (!cfg) return;
    const firewallViolation = isPrivateOrRestrictedHost(cfg.host, Number(cfg.port || 3306));
    if (firewallViolation) {
      return res.status(400).json({ success: false, error: firewallViolation });
    }
    let conn: mysql.Connection | null = null;
    try {
      conn = await openMySqlConnection(cfg);
      const liveCheck = await resolveMySqlLiveStaff(conn, session.staffId, session);
      if (!liveCheck.ok || !liveCheck.user) {
        await conn.end();
        conn = null;
        return res.status(liveCheck.statusCode || 403).json({
          success: false,
          code: liveCheck.code || 'ACCOUNT_INVALID_OR_DEACTIVATED',
          error: liveCheck.error || 'Staff account disabled or session revoked.',
        });
      }
      const serverStamped = buildImmutableAuditEvent({
        actorId: liveCheck.user.id,
        actorName: liveCheck.user.name,
        actorRole: liveCheck.user.role,
        branchId: liveCheck.user.assignedLocationId || (liveCheck.user.role === 'super_admin' ? 'all' : 'unassigned'),
        action: String(auditEvent.action || 'CLIENT_AUDIT_EVENT').slice(0, 100),
        targetEntity: String(auditEvent.targetEntity || 'general').slice(0, 80),
        targetId: String(auditEvent.targetId || auditEvent.id).slice(0, 128),
        previousValue: auditEvent.previousValue,
        newValue: auditEvent.newValue,
        reason: typeof auditEvent.reason === 'string' ? auditEvent.reason.slice(0, 500) : undefined,
        referenceTxId: typeof auditEvent.referenceTxId === 'string' ? auditEvent.referenceTxId.slice(0, 128) : undefined,
        // Never accept client-supplied approvedById/approvedByName/timestamp
      });
      const inserted = await insertAuditEventSql(conn, {
        ...serverStamped,
        id: String(auditEvent.id),
      });
      await conn.end();
      return res.json({ success: true, status: 'applied', auditEvent: inserted });
    } catch (err: any) {
      if (conn) try { await conn.end(); } catch {}
      if (err instanceof RedTeamSecurityError) {
        return res.status(err.statusCode).json({
          success: false,
          code: err.code,
          error: err.message,
        });
      }
      if (err?.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_AUDIT_EVENT',
          error: 'Audit events are append-only and cannot be overwritten.',
        });
      }
      return res.status(500).json({ success: false, error: formatMySqlError(err, cfg) });
    }
  });

  // POST /api/erp/operational/commit (Authenticated Non-GL Operational Writes for Locked Firestore Collections)
  app.post('/api/erp/operational/commit', apiRateLimiter, async (req, res) => {
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider !== 'firestore') {
      return res.status(409).json({
        success: false,
        code: 'AUTHORITATIVE_BACKEND_MISMATCH',
        error: 'Firestore operational commit endpoint is blocked while MySQL is the active authoritative backend.',
      });
    }
    const session = extractErpSessionFromRequest(req, signingSecret);
    if (!session) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'Verified ERP terminal session required.',
      });
    }
    try {
      const fsDb = getFirestoreDb();
      const liveStaff = await resolveFirestoreLiveStaff(fsDb, session.staffId);
      if (!liveStaff) {
        return res.status(403).json({
          success: false,
          code: 'ACCOUNT_INVALID_OR_DEACTIVATED',
          error: 'Staff account deactivated or missing.',
        });
      }
      if (Number(session.sessionVersion ?? 1) !== liveStaff.sessionVersion) {
        return res.status(401).json({
          success: false,
          code: 'SESSION_REVOKED',
          error: 'Session has been invalidated. Please sign in again.',
        });
      }
      const liveSession: ErpSessionUser = {
        ...session,
        staffId: liveStaff.id,
        username: liveStaff.username,
        name: liveStaff.name,
        role: liveStaff.role,
        assignedLocationId: liveStaff.assignedLocationId,
        sessionVersion: liveStaff.sessionVersion,
      };
      const out = await executeFirestoreOperationalBatch({
        db: fsDb,
        session: liveSession,
        operations: req.body?.operations || [],
        auditNote: req.body?.auditNote,
      });
      return res.json({ success: true, ...out });
    } catch (err: any) {
      if (isFirestoreAdminPermissionError(err)) {
        return res.status(503).json({
          success: false,
          code: 'FIRESTORE_ADMIN_IAM_REQUIRED',
          error: 'Backend Firestore access requires Cloud IAM permission (roles/datastore.user).',
        });
      }
      const msg = String(err?.message || 'Operational commit failed.');
      const codeStatus =
        msg.startsWith('RBAC_FORBIDDEN') ||
        msg.startsWith('BRANCH_SCOPE_DENIED') ||
        msg.startsWith('FORBIDDEN_COLLECTION') ||
        msg.startsWith('MUTATION_VIA_ATOMIC_ERP_ONLY')
          ? 403
          : msg.startsWith('DUPLICATE_')
          ? 409
          : 400;
      return res.status(codeStatus).json({
        success: false,
        error: sanitizeServerErrorMessage(err, 'Operational commit failed.'),
      });
    }
  });

  // POST /api/erp/integrity-check (12-Invariant Server Reconciliation & Audit)
  app.post('/api/erp/integrity-check', apiRateLimiter, async (req, res) => {
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    const session = extractErpSessionFromRequest(req, signingSecret);
    if (!session) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'Verified ERP staff session required.',
      });
    }

    if (provider === 'firestore') {
      try {
        const fsDb = getFirestoreDb();
        const liveStaff = await resolveFirestoreLiveStaff(fsDb, session.staffId);
        if (!liveStaff) {
          return res.status(403).json({
            success: false,
            code: 'ACCOUNT_INVALID_OR_DEACTIVATED',
            error: 'Staff account deactivated or missing.',
          });
        }
        if (Number(session.sessionVersion ?? 1) !== liveStaff.sessionVersion) {
          return res.status(401).json({
            success: false,
            code: 'SESSION_REVOKED',
            error: 'Session has been invalidated. Please sign in again.',
          });
        }
        const report = await runAdminFirestoreIntegrityCheck(fsDb);
        return res.json({ success: true, report });
      } catch (err: any) {
        if (isFirestoreAdminPermissionError(err)) {
          return res.status(503).json({
            success: false,
            code: 'FIRESTORE_ADMIN_IAM_REQUIRED',
            error: 'Backend Firestore access requires Cloud IAM permission (roles/datastore.user).',
          });
        }
        return res.status(500).json({
          success: false,
          error: sanitizeServerErrorMessage(err, 'Firestore integrity check failed.'),
        });
      }
    }

    const cfg = resolveEffectiveMysqlConfig(req, res, session.role);
    if (!cfg) return;
    const firewallViolation = isPrivateOrRestrictedHost(cfg.host, Number(cfg.port || 3306));
    if (firewallViolation) {
      return res.status(400).json({ success: false, error: firewallViolation });
    }

    let conn: mysql.Connection | null = null;
    try {
      conn = await openMySqlConnection(cfg);
      const liveCheck = await resolveMySqlLiveStaff(conn, session.staffId, session);
      if (!liveCheck.ok || !liveCheck.user) {
        await conn.end();
        conn = null;
        return res.status(liveCheck.statusCode || 403).json({
          success: false,
          code: liveCheck.code || 'ACCOUNT_INVALID_OR_DEACTIVATED',
          error: liveCheck.error || 'Staff account deactivated or session revoked.',
        });
      }
      const [
        chartOfAccounts,
        fiscalPeriods,
        journalEntries,
        journalLines,
        stockBalances,
        stockMovements,
        fabrics,
        customers,
        creditAccounts,
        suppliers,
        supplierInvoices,
        paymentAllocations,
        sales,
        returns,
        stockTransferNotes,
        goodsReceivedNotes,
        syncIdempotencyKeys,
        storeAllowsNegativeStock,
      ] = await Promise.all([
        safeSelectTable(conn, 'chart_of_accounts'),
        safeSelectTable(conn, 'fiscal_periods'),
        safeSelectTable(conn, 'journal_entries'),
        safeSelectTable(conn, 'journal_lines'),
        safeSelectTable(conn, 'stock_balances'),
        safeSelectTable(conn, 'stock_movements'),
        safeSelectTable(conn, 'fabrics'),
        safeSelectTable(conn, 'customers'),
        safeSelectTable(conn, 'customer_credit_accounts'),
        safeSelectTable(conn, 'suppliers'),
        safeSelectTable(conn, 'supplier_invoices'),
        safeSelectTable(conn, 'payment_allocations'),
        safeSelectTable(conn, 'sales'),
        safeSelectTable(conn, 'returns'),
        safeSelectTable(conn, 'stock_transfer_notes'),
        safeSelectTable(conn, 'goods_received_notes'),
        safeSelectTable(conn, 'sync_idempotency_keys'),
        resolveStoreAllowsNegativeStock(conn),
      ]);
      await conn.end();
      conn = null;

      const report = runErpIntegrityCheck({
        chartOfAccounts,
        fiscalPeriods,
        journalEntries,
        journalLines,
        stockBalances,
        stockMovements,
        fabrics,
        customers,
        creditAccounts,
        suppliers,
        supplierInvoices,
        paymentAllocations,
        sales,
        returns,
        stockTransferNotes,
        goodsReceivedNotes,
        syncIdempotencyKeys,
        storeAllowsNegativeStock,
      });

      return res.json({ success: true, report });
    } catch (err: any) {
      if (conn) try { await conn.end(); } catch {}
      if (err instanceof RedTeamSecurityError) {
        return res.status(err.statusCode).json({
          success: false,
          code: err.code,
          error: err.message,
        });
      }
      return res.status(500).json({ success: false, error: formatMySqlError(err, cfg) });
    }
  });

  // -------------------------------------------------------------
  // 3. Scoped Server-Side Query / Report Endpoints
  //    Replaces broad client reads with role, branch, field, pagination & date-range gates
  // -------------------------------------------------------------
  function parseScopedQueryParams(req: express.Request, liveUser: { role: string; assignedLocationId: string }) {
    const body = req.body || {};
    const assigned = typeof liveUser.assignedLocationId === 'string' ? liveUser.assignedLocationId.trim() : '';
    const isGlobalReader =
      liveUser.role === 'super_admin' ||
      ((liveUser.role === 'accountant' || liveUser.role === 'auditor') && assigned === 'all');

    const requestedBranch = typeof body.branchId === 'string' ? body.branchId.trim() : '';
    let effectiveBranch: string | null = null;

    if (!isGlobalReader) {
      if (!assigned) {
        return {
          error: {
            status: 403,
            code: 'BRANCH_SCOPE_DENIED',
            message: `Staff (${liveUser.role}) has no assigned branch scope; missing branch assignment never grants access.`,
          },
        };
      }
      if (requestedBranch && requestedBranch !== 'all' && requestedBranch !== assigned) {
        return {
          error: {
            status: 403,
            code: 'BRANCH_SCOPE_DENIED',
            message: `Staff assigned to branch "${assigned}" cannot query branch "${requestedBranch}".`,
          },
        };
      }
      effectiveBranch = assigned;
    } else if (requestedBranch && requestedBranch !== 'all') {
      effectiveBranch = requestedBranch;
    }

    const rawLimit = Number(body.limit ?? 100);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.trunc(rawLimit)), 200) : 100;
    const rawOffset = Number(body.offset ?? 0);
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;

    const fromDate = typeof body.fromDate === 'string' && body.fromDate.trim() ? body.fromDate.trim().slice(0, 10) : '';
    const toDate = typeof body.toDate === 'string' && body.toDate.trim() ? body.toDate.trim().slice(0, 10) : '';
    const search = typeof body.search === 'string' ? body.search.trim().toLowerCase() : '';

    return {
      isGlobalReader,
      effectiveBranch,
      limit,
      offset,
      fromDate,
      toDate,
      search,
    };
  }

  function applyDateAndPagination<T extends Record<string, any>>(
    rows: T[],
    dateField: string[],
    fromDate: string,
    toDate: string,
    limit: number,
    offset: number
  ) {
    const filtered = rows.filter((row) => {
      if (!fromDate && !toDate) return true;
      let rawDate = '';
      for (const f of dateField) {
        if (row[f]) {
          rawDate = String(row[f]).slice(0, 10);
          break;
        }
      }
      if (!rawDate) return true;
      if (fromDate && rawDate < fromDate) return false;
      if (toDate && rawDate > toDate) return false;
      return true;
    });
    const total = filtered.length;
    const page = filtered.slice(offset, offset + limit);
    return {
      rows: page,
      total,
      limit,
      offset,
      hasMore: offset + page.length < total,
    };
  }

  async function runScopedErpQuery(
    req: express.Request,
    res: express.Response,
    allowedRoles: readonly string[],
    handler: (ctx: {
      conn: mysql.Connection | null;
      fsDb: FirestoreAdminLike | null;
      liveUser: { id: string; username: string; name: string; role: string; assignedLocationId: string; sessionVersion: number };
      scope: ReturnType<typeof parseScopedQueryParams>;
    }) => Promise<Record<string, any>>
  ) {
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    const session = extractErpSessionFromRequest(req, signingSecret);
    if (!session) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'Verified ERP staff session required.',
      });
    }

    if (provider === 'firestore') {
      try {
        const fsDb = getFirestoreDb();
        const liveStaff = await resolveFirestoreLiveStaff(fsDb, session.staffId);
        if (!liveStaff) {
          return res.status(403).json({
            success: false,
            code: 'ACCOUNT_INVALID_OR_DEACTIVATED',
            error: 'Staff account deactivated or missing.',
          });
        }
        if (Number(session.sessionVersion ?? 1) !== liveStaff.sessionVersion) {
          return res.status(401).json({
            success: false,
            code: 'SESSION_REVOKED',
            error: 'Session has been invalidated. Please sign in again.',
          });
        }
        if (!allowedRoles.includes(liveStaff.role)) {
          return res.status(403).json({
            success: false,
            code: 'RBAC_FORBIDDEN',
            error: `Role "${liveStaff.role}" is not permitted to query this resource.`,
          });
        }
        const scope = parseScopedQueryParams(req, liveStaff);
        if ('error' in scope && scope.error) {
          return res.status(scope.error.status).json({
            success: false,
            code: scope.error.code,
            error: scope.error.message,
          });
        }
        const payload = await handler({ conn: null, fsDb, liveUser: liveStaff, scope });
        return res.json({ success: true, ...payload });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: sanitizeServerErrorMessage(err, 'Scoped query failed.'),
        });
      }
    }

    const cfg = resolveEffectiveMysqlConfig(req, res, session.role);
    if (!cfg) return;
    const firewallViolation = isPrivateOrRestrictedHost(cfg.host, Number(cfg.port || 3306));
    if (firewallViolation) {
      return res.status(400).json({ success: false, error: firewallViolation });
    }

    let conn: mysql.Connection | null = null;
    try {
      conn = await openMySqlConnection(cfg);
      const liveCheck = await resolveMySqlLiveStaff(conn, session.staffId, session);
      if (!liveCheck.ok || !liveCheck.user) {
        await conn.end();
        conn = null;
        return res.status(liveCheck.statusCode || 403).json({
          success: false,
          code: liveCheck.code || 'ACCOUNT_INVALID_OR_DEACTIVATED',
          error: liveCheck.error || 'Staff account deactivated or session revoked.',
        });
      }
      if (!allowedRoles.includes(liveCheck.user.role)) {
        await conn.end();
        conn = null;
        return res.status(403).json({
          success: false,
          code: 'RBAC_FORBIDDEN',
          error: `Role "${liveCheck.user.role}" is not permitted to query this resource.`,
        });
      }
      const scope = parseScopedQueryParams(req, liveCheck.user);
      if ('error' in scope && scope.error) {
        await conn.end();
        conn = null;
        return res.status(scope.error.status).json({
          success: false,
          code: scope.error.code,
          error: scope.error.message,
        });
      }
      const payload = await handler({ conn, fsDb: null, liveUser: liveCheck.user, scope });
      await conn.end();
      conn = null;
      return res.json({ success: true, ...payload });
    } catch (err: any) {
      if (conn) try { await conn.end(); } catch {}
      if (err instanceof RedTeamSecurityError) {
        return res.status(err.statusCode).json({
          success: false,
          code: err.code,
          error: err.message,
        });
      }
      return res.status(500).json({ success: false, error: formatMySqlError(err, cfg) });
    }
  }

  async function readSourceRows(
    conn: mysql.Connection | null,
    fsDb: FirestoreAdminLike | null,
    mysqlTable: string,
    fsCollection: string
  ): Promise<Record<string, any>[]> {
    if (fsDb) {
      const snap = await fsDb.collection(fsCollection).get();
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
    }
    if (conn) {
      return safeSelectTable(conn, mysqlTable);
    }
    return [];
  }

  app.post('/api/erp/query/sales', apiRateLimiter, async (req, res) => {
    const allowed = [
      'super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'auditor', 'wholesale_manager',
    ];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, liveUser, scope }) => {
      if ('error' in scope) return {};
      const raw = await readSourceRows(conn, fsDb, 'sales', 'sales');
      const branchFiltered = raw.filter(
        (s) => !scope.effectiveBranch || s.locationId === scope.effectiveBranch
      );
      const paged = applyDateAndPagination(
        branchFiltered,
        ['date', 'createdAt', 'timestamp'],
        scope.fromDate,
        scope.toDate,
        scope.limit,
        scope.offset
      );
      // Field restriction: ordinary cashiers only see counter-relevant invoice fields (no cost/margin internals)
      const hideMargin = liveUser.role === 'cashier' || liveUser.role === 'staff';
      const projected = paged.rows.map((s) => {
        if (!hideMargin) return s;
        const { costPriceTotal: _c, grossProfit: _g, ...safeSale } = s;
        return safeSale;
      });
      return { ...paged, rows: projected, branchFilter: scope.effectiveBranch || 'all' };
    });
  });

  app.post('/api/erp/query/ledger', apiRateLimiter, async (req, res) => {
    const allowed = ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, scope }) => {
      if ('error' in scope) return {};
      const [rawEntries, rawLines] = await Promise.all([
        readSourceRows(conn, fsDb, 'journal_entries', 'journalEntries'),
        readSourceRows(conn, fsDb, 'journal_lines', 'journalLines'),
      ]);
      const scopedEntries = rawEntries.filter(
        (je) => !scope.effectiveBranch || je.locationId === scope.effectiveBranch
      );
      const pagedEntries = applyDateAndPagination(
        scopedEntries,
        ['entryDate', 'postedAt'],
        scope.fromDate,
        scope.toDate,
        scope.limit,
        scope.offset
      );
      const entryIds = new Set(pagedEntries.rows.map((e) => e.id));
      const scopedLines = rawLines.filter((l) => entryIds.has(l.journalEntryId));
      return {
        ...pagedEntries,
        journalEntries: pagedEntries.rows,
        journalLines: scopedLines,
        branchFilter: scope.effectiveBranch || 'all',
      };
    });
  });

  app.post('/api/erp/query/cash-treasury', apiRateLimiter, async (req, res) => {
    const allowed = ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor', 'cashier'];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, liveUser, scope }) => {
      if ('error' in scope) return {};
      const rawCash = await readSourceRows(conn, fsDb, 'cash_transactions', 'cashTransactions');
      const scopedCash = rawCash.filter(
        (c) => !scope.effectiveBranch || c.locationId === scope.effectiveBranch
      );
      const paged = applyDateAndPagination(
        scopedCash,
        ['date', 'timestamp'],
        scope.fromDate,
        scope.toDate,
        scope.limit,
        scope.offset
      );
      let bankAccounts: Record<string, any>[] = [];
      if (['super_admin', 'accountant', 'auditor', 'branch_admin'].includes(liveUser.role)) {
        const rawBanks = await readSourceRows(conn, fsDb, 'bank_accounts', 'bankAccounts');
        bankAccounts = rawBanks.map((b) => ({
          id: b.id,
          bankName: b.bankName,
          accountName: b.accountName,
          accountNumberMasked:
            typeof b.accountNumber === 'string' && b.accountNumber.length > 4
              ? `****${b.accountNumber.slice(-4)}`
              : '****',
          balance: b.balance,
          locationId: b.locationId,
        }));
      }
      return {
        ...paged,
        cashTransactions: paged.rows,
        bankAccounts,
        branchFilter: scope.effectiveBranch || 'all',
      };
    });
  });

  app.post('/api/erp/query/customers', apiRateLimiter, async (req, res) => {
    const allowed = [
      'super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'auditor', 'wholesale_manager',
    ];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, liveUser, scope }) => {
      if ('error' in scope) return {};
      const [rawCust, rawCredit] = await Promise.all([
        readSourceRows(conn, fsDb, 'customers', 'customers'),
        readSourceRows(conn, fsDb, 'customer_credit_accounts', 'customerCreditAccounts'),
      ]);
      const creditMap = new Map(rawCredit.map((c) => [c.customerId || c.id, c]));
      const filtered = rawCust.filter((c) => {
        if (scope.search) {
          const hay = `${c.name || ''} ${c.phone || ''} ${c.id || ''}`.toLowerCase();
          if (!hay.includes(scope.search)) return false;
        }
        return true;
      });
      const paged = applyDateAndPagination(filtered, ['createdAt'], '', '', scope.limit, scope.offset);
      const restrictPii = liveUser.role === 'cashier';
      const projected = paged.rows.map((c) => {
        const cr = creditMap.get(c.id);
        return {
          id: c.id,
          name: c.name,
          phone: c.phone || '',
          ...(restrictPii ? {} : { email: c.email || '', notes: c.notes || '' }),
          loyaltyPoints: c.loyaltyPoints ?? 0,
          loyaltyTier: c.loyaltyTier || 'Bronze Weaver',
          creditLimit: cr?.creditLimit ?? c.creditLimit ?? 0,
          outstandingBalance: cr?.outstandingBalance ?? c.outstandingBalance ?? 0,
        };
      });
      return { ...paged, rows: projected };
    });
  });

  app.post('/api/erp/query/suppliers', apiRateLimiter, async (req, res) => {
    const allowed = ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'accountant', 'auditor'];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, scope }) => {
      if ('error' in scope) return {};
      const [rawSuppliers, rawInvoices, rawTxs] = await Promise.all([
        readSourceRows(conn, fsDb, 'suppliers', 'suppliers'),
        readSourceRows(conn, fsDb, 'supplier_invoices', 'supplierInvoices'),
        readSourceRows(conn, fsDb, 'supplier_transactions', 'supplierTransactions'),
      ]);
      const scopedInvoices = rawInvoices.filter(
        (inv) => !scope.effectiveBranch || inv.locationId === scope.effectiveBranch
      );
      const pagedInv = applyDateAndPagination(
        scopedInvoices,
        ['invoiceDate', 'createdAt'],
        scope.fromDate,
        scope.toDate,
        scope.limit,
        scope.offset
      );
      const scopedTxs = applyDateAndPagination(
        rawTxs.filter((tx) => !scope.effectiveBranch || !tx.locationId || tx.locationId === scope.effectiveBranch),
        ['date', 'timestamp'],
        scope.fromDate,
        scope.toDate,
        scope.limit,
        0
      ).rows;
      return {
        ...pagedInv,
        suppliers: rawSuppliers.slice(0, scope.limit),
        supplierInvoices: pagedInv.rows,
        supplierTransactions: scopedTxs,
        branchFilter: scope.effectiveBranch || 'all',
      };
    });
  });

  app.post('/api/erp/query/audit-events', apiRateLimiter, async (req, res) => {
    const allowed = ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, scope }) => {
      if ('error' in scope) return {};
      const rawEvents = await readSourceRows(conn, fsDb, 'audit_events', 'auditEvents');
      const scoped = rawEvents.filter(
        (ev) => !scope.effectiveBranch || ev.branchId === scope.effectiveBranch
      );
      const paged = applyDateAndPagination(
        scoped,
        ['timestamp', 'createdAt'],
        scope.fromDate,
        scope.toDate,
        scope.limit,
        scope.offset
      );
      return { ...paged, branchFilter: scope.effectiveBranch || 'all' };
    });
  });

  app.post('/api/erp/query/stock', apiRateLimiter, async (req, res) => {
    const allowed = [
      'super_admin', 'branch_admin', 'store_manager', 'inventory_manager',
      'cashier', 'accountant', 'auditor', 'cutting_master', 'tailor_master',
    ];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, liveUser, scope }) => {
      if ('error' in scope) return {};
      const [rawBalances, rawMovements] = await Promise.all([
        readSourceRows(conn, fsDb, 'stock_balances', 'stockBalances'),
        readSourceRows(conn, fsDb, 'stock_movements', 'stockMovements'),
      ]);
      const scopedBal = rawBalances.filter(
        (b) => !scope.effectiveBranch || b.branchId === scope.effectiveBranch
      );
      const hideCosts = liveUser.role === 'cashier' || liveUser.role === 'staff';
      const balancesOut = scopedBal.slice(scope.offset, scope.offset + scope.limit).map((b) => {
        if (!hideCosts) return b;
        const { avgUnitCost: _a, totalValuation: _v, ...rest } = b;
        return rest;
      });
      const scopedMov = rawMovements.filter(
        (m) => !scope.effectiveBranch || m.branchId === scope.effectiveBranch
      );
      const movPage = applyDateAndPagination(
        scopedMov,
        ['timestamp'],
        scope.fromDate,
        scope.toDate,
        scope.limit,
        scope.offset
      );
      const movementsOut = movPage.rows.map((m) => {
        if (!hideCosts) return m;
        const { unitCostAtEvent: _u, totalCostImpact: _t, ...rest } = m;
        return rest;
      });
      return {
        stockBalances: balancesOut,
        stockMovements: movementsOut,
        totalBalances: scopedBal.length,
        totalMovements: movPage.total,
        branchFilter: scope.effectiveBranch || 'all',
      };
    });
  });

  app.post('/api/erp/query/staff', apiRateLimiter, async (req, res) => {
    const allowed = ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, scope }) => {
      if ('error' in scope) return {};
      const rawStaff = await readSourceRows(conn, fsDb, 'staff_users', 'staffUsers');
      const scoped = rawStaff.filter(
        (u) =>
          !scope.effectiveBranch ||
          u.assignedLocationId === 'all' ||
          u.assignedLocationId === scope.effectiveBranch
      );
      const projected = scoped.slice(scope.offset, scope.offset + scope.limit).map((u) => ({
        id: u.id,
        name: u.name,
        username: u.username,
        role: u.role,
        assignedLocationId: u.assignedLocationId
          ? String(u.assignedLocationId).trim()
          : u.role === 'super_admin'
          ? 'all'
          : '',
        active: u.active !== 0 && u.active !== false,
        sessionVersion: Number(u.sessionVersion ?? 1) || 1,
        phone: u.phone || '',
        email: u.email || '',
        customPermissions: u.customPermissions || {},
      }));
      return {
        rows: projected,
        total: scoped.length,
        limit: scope.limit,
        offset: scope.offset,
      };
    });
  });
}
