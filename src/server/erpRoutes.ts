import express from 'express';
import mysql from 'mysql2/promise';
import {
  clearSessionCookie,
  consumeOverrideTokenPersistent,
  ErpOverrideClaims,
  ErpSessionUser,
  extractErpSessionFromRequest,
  isMySqlBootstrapEligible,
  issueOverrideToken,
  issueSessionTokenForUser,
  markOverrideConsumedInMemory,
  resolveMySqlLiveStaff,
  revokeMySqlStaffSessions,
  rolePermitsAction,
  SensitiveActionType,
  SESSION_IDLE_TTL_MS,
  SESSION_REFRESH_INTERVAL_MS,
  SESSION_REMEMBER_TTL_MS,
  setSessionCookie,
  upsertMySqlStaffWithCredentials,
  userHasBranchAccess,
  verifyErpToken,
  verifyMySqlStaffCredential,
} from './erpAuth';
import {
  AuthThrottleGuard,
  AuthThrottleStoreUnavailableError,
  defaultAuthThrottleGuard,
  isStrongSecurityPin,
  validateStrongAdminPassword,
} from './authThrottle';
import { resolveTrustedClientIp } from './rateLimiter';
import {
  isLikelyDbConnectivityError,
  isProductionNodeEnv,
  resolveAuthoritativeBackendConstraint,
  sanitizeServerErrorMessage,
} from './runtimeConfig';
import { SystemDatabaseResolution } from './backendAuthorityStore';
import {
  ALLOWED_BACKUP_MYSQL_TABLES,
  mapRecordForMysqlBackupRestore,
  mergePreservedStoreSettings,
  sanitizeStaffUserForBackup,
  stripPrototypePollutionDeep,
  SYSTEM_BACKUP_MAPPINGS,
  unwrapMysqlStoreSettingsRow,
} from '../utils/systemBackupUtils';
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
  createFirstSuperAdminFirestoreAtomic,
  FirebaseAdminAuthLike,
  FirestoreAdminLike,
  resolveFirestoreLiveStaff,
  revokeFirestoreStaffSessions,
  verifyPersistedFirstSuperAdminFirestore,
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
  normalizeStoredSaleChannel,
  reconcileSaleAgainstServerAuthority,
  SaleValidationSecurityError,
} from './saleSecurityEngine';
import {
  assertSafeWebhookUrlAsync,
  buildWaMeLink,
  dispatchViaWhatsAppProvider,
  interpolateWhatsAppTemplate,
  isWithinQuietHours,
  normalizeWhatsAppPhone,
  stripWhatsAppSecretsFromSettings,
  WhatsAppProviderSecretBundle,
} from './whatsappDispatcher';
import {
  AnalyticsChannelFilter,
  AnalyticsGranularity,
  AnalyticsProductSort,
  AnalyticsTrendMetric,
  computeManagementIntelligence,
  isSaleVoided,
  resolveIntelligencePermissions,
  resolveReturnChannel,
} from './managementIntelligenceEngine';
import { isItemVisibleToDummyAdmin } from '../utils/dummyAdminUtils';

function sanitizeDummyAdminSettings(raw: unknown): Record<string, any> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const src = raw as Record<string, any>;
  const rawPct = Number(src.salesVisibilityPercentage);
  const clampedPct = Number.isFinite(rawPct) ? Math.min(100, Math.max(1, Math.round(rawPct))) : 45;
  return {
    enabled: Boolean(src.enabled),
    username: typeof src.username === 'string' ? src.username.trim().slice(0, 64) : '',
    name: typeof src.name === 'string' ? src.name.trim().slice(0, 120) : '',
    salesVisibilityPercentage: clampedPct,
    maskReportsRevenue: src.maskReportsRevenue !== false,
    assignedLocationId:
      typeof src.assignedLocationId === 'string' && src.assignedLocationId.trim()
        ? src.assignedLocationId.trim().slice(0, 64)
        : 'all',
    password: '',
    pin: '',
  };
}

function resolveDummyAdminFromSettings(
  settings: Record<string, any> | null | undefined,
  liveUser: { username?: string; isDummyAdmin?: boolean }
): {
  isDummyAdmin: boolean;
  percentage: number;
  maskReportsRevenue: boolean;
  settings: Record<string, any> | null;
} {
  const safeDummy = sanitizeDummyAdminSettings(settings?.dummyAdminSettings);
  const usernameLower = String(liveUser?.username || '').trim().toLowerCase();
  const cfgUsernameLower = String(safeDummy?.username || '').trim().toLowerCase();
  const matchesConfigured = Boolean(
    safeDummy?.enabled === true && cfgUsernameLower && usernameLower && usernameLower === cfgUsernameLower
  );
  const isDummy = liveUser?.isDummyAdmin === true || matchesConfigured;
  return {
    isDummyAdmin: isDummy,
    percentage: safeDummy?.salesVisibilityPercentage ?? 45,
    maskReportsRevenue: safeDummy ? safeDummy.maskReportsRevenue !== false : true,
    settings: safeDummy,
  };
}
import {
  createCustomerCreditTxSql,
  insertActivityLogAppendOnlySql,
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
  resolveSystemState?: () => SystemDatabaseResolution;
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
  authThrottleGuard?: AuthThrottleGuard;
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
    ...(input.saleChannel ? { saleChannel: input.saleChannel } : {}),
  };

  try {
    await conn.query(
      'INSERT INTO `journal_entries` (`id`, `entryNumber`, `postingDate`, `fiscalPeriodId`, `locationId`, `sourceModule`, `sourceDocumentId`, `sourceReference`, `description`, `status`, `idempotencyKey`, `createdBy`, `createdAt`, `totalDebit`, `totalCredit`, `linesCount`, `saleChannel`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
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
        entry.saleChannel || null,
      ]
    );
  } catch (err: any) {
    if (err?.code === 'ER_BAD_FIELD_ERROR') {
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
    } else {
      throw err;
    }
  }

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
    authThrottleGuard = defaultAuthThrottleGuard,
  } = deps;

  function resolveDeviceFingerprint(req: express.Request): string {
    const headerDev =
      String(req.headers['x-device-id'] || '').trim() ||
      String(req.headers['x-terminal-id'] || '').trim();
    if (headerDev) return headerDev.slice(0, 128);
    const ua = String(req.headers['user-agent'] || '').slice(0, 200);
    const lang = String(req.headers['accept-language'] || '').slice(0, 64);
    return ua || lang ? `${ua}|${lang}` : 'unknown-device';
  }

  async function recordFailedOverrideAuditSql(
    conn: mysql.Connection,
    params: {
      account: string;
      action: string;
      branchId: string;
      clientIp: string;
      reason: string;
      requesterId?: string;
    }
  ): Promise<void> {
    try {
      const ev = buildImmutableAuditEvent({
        actorId: params.requesterId || 'unauthenticated',
        actorName: params.requesterId || 'Override Requester',
        actorRole: 'override_requester',
        branchId: params.branchId || 'global',
        action: 'OVERRIDE_VERIFICATION_FAILED',
        targetEntity: 'staff_override',
        targetId: params.account.slice(0, 128),
        newValue: {
          requestedAction: params.action,
          clientIp: params.clientIp,
          reason: params.reason,
        },
        reason: `Failed manager override verification (${params.reason})`,
      });
      await insertAuditEventSql(conn, ev);
    } catch {}
  }

  async function recordFailedOverrideAuditFirestore(
    fsDb: FirestoreAdminLike,
    params: {
      account: string;
      action: string;
      branchId: string;
      clientIp: string;
      reason: string;
      requesterId?: string;
    }
  ): Promise<void> {
    try {
      const ev = buildImmutableAuditEvent({
        actorId: params.requesterId || 'unauthenticated',
        actorName: params.requesterId || 'Override Requester',
        actorRole: 'override_requester',
        branchId: params.branchId || 'global',
        action: 'OVERRIDE_VERIFICATION_FAILED',
        targetEntity: 'staff_override',
        targetId: params.account.slice(0, 128),
        newValue: {
          requestedAction: params.action,
          clientIp: params.clientIp,
          reason: params.reason,
        },
        reason: `Failed manager override verification (${params.reason})`,
      });
      const nowMs = Date.now();
      await executeAdminFirestoreAuditEvent({
        db: fsDb,
        session: {
          staffId: params.requesterId || 'unauthenticated',
          username: params.requesterId || 'unauthenticated',
          name: params.requesterId || 'Override Requester',
          role: 'override_requester',
          assignedLocationId: params.branchId || 'global',
          iat: nowMs,
          exp: nowMs + 60_000,
        },
        auditEvent: ev,
      });
    } catch {}
  }

  function resolveAuthoritativeProvider(
    req: express.Request,
    res: express.Response
  ): 'firestore' | 'mysql' | null {
    if (isProductionNodeEnv() && (!signingSecret || signingSecret.length < 32)) {
      res.status(503).json({
        success: false,
        code: 'PRODUCTION_CONFIG_ERROR',
        diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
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
        diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
        error: `Database provider "${explicit}" cannot run live authoritative ERP transactions. Select either "mysql" or "firestore" exclusively.`,
      });
      return null;
    }

    const lock = resolveAuthoritativeBackendConstraint();
    if (lock.error) {
      res.status(503).json({
        success: false,
        code: 'PRODUCTION_CONFIG_ERROR',
        diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
        error: lock.error,
      });
      return null;
    }
    if (lock.backend) {
      if (explicit && explicit !== lock.backend) {
        res.status(409).json({
          success: false,
          code: 'AUTHORITATIVE_BACKEND_MISMATCH',
          diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
          error: `Server authoritative backend is locked to "${lock.backend}". Requests targeting "${explicit}" are rejected to guarantee mutual exclusivity.`,
        });
        return null;
      }
      return lock.backend;
    }

    if (deps.resolveSystemState) {
      let state: SystemDatabaseResolution;
      try {
        state = deps.resolveSystemState();
      } catch {
        res.status(503).json({
          success: false,
          code: 'SYSTEM_STATE_RESOLUTION_FAILED',
          diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
          error: 'Authoritative backend configuration could not be resolved on the server.',
        });
        return null;
      }
      if (state.configError) {
        res.status(503).json({
          success: false,
          code: state.configErrorCode || 'PRODUCTION_CONFIG_ERROR',
          diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
          error: state.configError,
        });
        return null;
      }
      if (state.conflict) {
        res.status(503).json({
          success: false,
          code: 'AUTHORITATIVE_BACKEND_CONFLICT',
          diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
          error: 'Both MySQL and Firestore are configured without a single persisted authoritative backend.',
        });
        return null;
      }
      const enforced = state.persistedAuthoritativeBackend || state.effectiveAuthoritativeBackend;
      if (enforced) {
        if (explicit && explicit !== enforced) {
          res.status(409).json({
            success: false,
            code: 'AUTHORITATIVE_BACKEND_MISMATCH',
            diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
            error: `Server authoritative backend is set to "${enforced}". Requests targeting "${explicit}" are rejected to enforce single-database authority.`,
          });
          return null;
        }
        return enforced;
      }
      if (state.setupRequired) {
        res.status(503).json({
          success: false,
          code: 'AUTHORITATIVE_BACKEND_NOT_CONFIGURED',
          diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
          error: 'No authoritative database backend is configured on the server.',
        });
        return null;
      }
    }

    let persistedBackend: 'mysql' | 'firestore' | null = null;
    try {
      persistedBackend = deps.resolvePersistedBackend?.() || null;
    } catch {
      res.status(503).json({
        success: false,
        code: 'AUTHORITY_STORE_READ_ERROR',
        diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
        error: 'Failed to read persisted authoritative backend configuration.',
      });
      return null;
    }
    if (persistedBackend) {
      if (explicit && explicit !== persistedBackend) {
        res.status(409).json({
          success: false,
          code: 'AUTHORITATIVE_BACKEND_MISMATCH',
          diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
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
          diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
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
        diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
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
        decimalNumbers: true,
        connectTimeout: 5000,
      });
    }
    return mysql.createConnection({
      ...config,
      decimalNumbers: true,
      connectTimeout: 5000,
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
    const { username, password, pin, firebaseIdToken, rememberMe: rawRememberMe, config: userConfig } = req.body || {};
    const rememberMe = rawRememberMe === true;
    if (!username || (!password && !pin)) {
      return res
        .status(400)
        .json({ success: false, error: 'Username and password or PIN are required.' });
    }

    const accountKey = String(username).trim().toLowerCase();
    const clientIp = resolveTrustedClientIp(req);
    const deviceFingerprint = resolveDeviceFingerprint(req);

    let preCheck;
    try {
      preCheck = await authThrottleGuard.checkAsync({
        scope: 'login',
        account: accountKey,
        ip: clientIp,
        deviceFingerprint,
      });
    } catch (err: any) {
      if (err instanceof AuthThrottleStoreUnavailableError) {
        return res.status(503).json({
          success: false,
          code: err.code,
          diagnosticCode: 'AUTH_DATABASE_UNAVAILABLE',
          error: err.message,
        });
      }
      throw err;
    }
    if (!preCheck.allowed) {
      res.setHeader('Retry-After', String(preCheck.retryAfterSec));
      return res.status(429).json({
        success: false,
        code: preCheck.reason || 'AUTH_THROTTLED',
        retryAfterSec: preCheck.retryAfterSec,
        error: 'Too many failed sign-in attempts. Please wait before trying again.',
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
        let phase: 'connect' | 'lookup' | 'session' = 'connect';
        try {
          conn = await openMySqlConnection(cfg);
          phase = 'lookup';
          const result = await verifyMySqlStaffCredential({
            conn,
            usernameOrId: String(username),
            password,
            pin,
          });
          await conn.end();
          conn = null;
          if (!result.ok || !result.user) {
            const failState = await authThrottleGuard.recordFailureAsync({
              scope: 'login',
              account: accountKey,
              ip: clientIp,
              deviceFingerprint,
            });
            if (!failState.allowed) {
              res.setHeader('Retry-After', String(failState.retryAfterSec));
              return res.status(429).json({
                success: false,
                code: failState.reason || 'AUTH_LOCKED',
                retryAfterSec: failState.retryAfterSec,
                error: 'Too many failed sign-in attempts. Account temporarily locked.',
              });
            }
            return res
              .status(401)
              .json({ success: false, error: 'Invalid credentials.' });
          }
          await authThrottleGuard.recordSuccessAsync({
            scope: 'login',
            account: accountKey,
            ip: clientIp,
            deviceFingerprint,
          });
          phase = 'session';
          const expiresAt = Date.now() + (rememberMe ? SESSION_REMEMBER_TTL_MS : SESSION_IDLE_TTL_MS);
          const token = issueSessionTokenForUser(result.user, signingSecret, { rememberMe });
          setSessionCookie(res, token, { rememberMe });
          return res.json({
            success: true,
            token,
            user: result.user,
            rememberMe,
            expiresAt,
            idleTimeoutMs: rememberMe ? null : SESSION_IDLE_TTL_MS,
          });
        } catch (err: any) {
          if (conn) try { await conn.end(); } catch {}
          if (err instanceof AuthThrottleStoreUnavailableError) {
            return res.status(503).json({
              success: false,
              code: err.code,
              diagnosticCode: 'AUTH_DATABASE_UNAVAILABLE',
              error: err.message,
            });
          }
          if (phase === 'session') {
            return res.status(500).json({
              success: false,
              code: 'AUTH_SESSION_INIT_FAILED',
              diagnosticCode: 'AUTH_SESSION_INIT_FAILED',
              error: 'Failed to initialize authenticated session.',
            });
          }
          if (phase === 'connect' || isLikelyDbConnectivityError(err)) {
            return res.status(503).json({
              success: false,
              code: 'AUTH_DATABASE_UNAVAILABLE',
              diagnosticCode: 'AUTH_DATABASE_UNAVAILABLE',
              error: formatMySqlError(err, cfg),
            });
          }
          return res.status(500).json({
            success: false,
            code: 'AUTH_CREDENTIAL_LOOKUP_FAILED',
            diagnosticCode: 'AUTH_CREDENTIAL_LOOKUP_FAILED',
            error: 'Authoritative credential lookup failed.',
          });
        }
      }

      return res.status(503).json({
        success: false,
        code: 'MYSQL_CONFIG_UNAVAILABLE',
        diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
        error: 'MySQL credential login endpoint requires valid server MySQL database configuration.',
      });
    }

    let fsPhase: 'db_init' | 'lookup' | 'session' = 'db_init';
    try {
      const fsDb = getFirestoreDb();
      fsPhase = 'lookup';
      const result = await verifyFirestoreStaffCredential({
        db: fsDb,
        usernameOrId: String(username),
        password,
        pin,
      });
      if (!result.ok || !result.user) {
        const failState = await authThrottleGuard.recordFailureAsync({
          scope: 'login',
          account: accountKey,
          ip: clientIp,
          deviceFingerprint,
        });
        if (!failState.allowed) {
          res.setHeader('Retry-After', String(failState.retryAfterSec));
          return res.status(429).json({
            success: false,
            code: failState.reason || 'AUTH_LOCKED',
            retryAfterSec: failState.retryAfterSec,
            error: 'Too many failed sign-in attempts. Account temporarily locked.',
          });
        }
        return res
          .status(401)
          .json({ success: false, error: 'Invalid credentials.' });
      }
      await authThrottleGuard.recordSuccessAsync({
        scope: 'login',
        account: accountKey,
        ip: clientIp,
        deviceFingerprint,
      });
      fsPhase = 'session';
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
      const expiresAt = Date.now() + (rememberMe ? SESSION_REMEMBER_TTL_MS : SESSION_IDLE_TTL_MS);
      const token = issueSessionTokenForUser(result.user, signingSecret, { rememberMe });
      setSessionCookie(res, token, { rememberMe });
      return res.json({
        success: true,
        token,
        user: result.user,
        terminalSessionSynced,
        rememberMe,
        expiresAt,
        idleTimeoutMs: rememberMe ? null : SESSION_IDLE_TTL_MS,
      });
    } catch (err: any) {
      if (err instanceof AuthThrottleStoreUnavailableError) {
        return res.status(503).json({
          success: false,
          code: err.code,
          diagnosticCode: 'AUTH_DATABASE_UNAVAILABLE',
          error: err.message,
        });
      }
      if (isFirestoreAdminPermissionError(err)) {
        return res.status(503).json({
          success: false,
          code: 'FIRESTORE_ADMIN_IAM_REQUIRED',
          diagnosticCode: 'AUTH_DATABASE_UNAVAILABLE',
          error:
            'Backend Firestore access requires Cloud IAM permission (roles/datastore.user) on the runtime service account.',
        });
      }
      if (fsPhase === 'session') {
        return res.status(500).json({
          success: false,
          code: 'AUTH_SESSION_INIT_FAILED',
          diagnosticCode: 'AUTH_SESSION_INIT_FAILED',
          error: 'Failed to initialize authenticated session.',
        });
      }
      if (fsPhase === 'db_init' || isLikelyDbConnectivityError(err)) {
        return res.status(503).json({
          success: false,
          code: 'AUTH_DATABASE_UNAVAILABLE',
          diagnosticCode: 'AUTH_DATABASE_UNAVAILABLE',
          error: sanitizeServerErrorMessage(err, 'Authoritative Firestore database is currently unavailable.'),
        });
      }
      return res.status(500).json({
        success: false,
        code: 'AUTH_CREDENTIAL_LOOKUP_FAILED',
        diagnosticCode: 'AUTH_CREDENTIAL_LOOKUP_FAILED',
        error: 'Authoritative credential lookup failed.',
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

    const accountKey = String(staffIdOrUsername).trim().toLowerCase();
    const actionKey = String(action).trim();
    const branchKey = String(branchId || '').trim();
    const requesterSession = extractErpSessionFromRequest(req, signingSecret);
    const bodyRequestedBy = req.body?.requestedByStaffId
      ? String(req.body.requestedByStaffId).trim()
      : '';
    if (requesterSession?.staffId && bodyRequestedBy && bodyRequestedBy !== requesterSession.staffId) {
      return res.status(403).json({
        success: false,
        code: 'OVERRIDE_SESSION_MISMATCH',
        error: 'Override requestedByStaffId does not match the authenticated operator session.',
      });
    }
    const requesterId = requesterSession?.staffId || bodyRequestedBy || undefined;
    const clientIp = resolveTrustedClientIp(req);
    const deviceFingerprint = resolveDeviceFingerprint(req);

    let preCheck;
    try {
      preCheck = await authThrottleGuard.checkAsync({
        scope: 'override',
        account: accountKey,
        ip: clientIp,
        deviceFingerprint,
        action: actionKey,
      });
    } catch (err: any) {
      if (err instanceof AuthThrottleStoreUnavailableError) {
        return res.status(503).json({ success: false, code: err.code, error: err.message });
      }
      throw err;
    }
    if (!preCheck.allowed) {
      res.setHeader('Retry-After', String(preCheck.retryAfterSec));
      return res.status(429).json({
        success: false,
        code: preCheck.reason || 'OVERRIDE_LOCKED',
        retryAfterSec: preCheck.retryAfterSec,
        error: 'Too many failed override attempts. Approval temporarily locked.',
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
          if (!resAuth.ok || !resAuth.user) {
            const failState = await authThrottleGuard.recordFailureAsync({
              scope: 'override',
              account: accountKey,
              ip: clientIp,
              deviceFingerprint,
              action: actionKey,
            });
            await recordFailedOverrideAuditSql(conn, {
              account: accountKey,
              action: actionKey,
              branchId: branchKey,
              clientIp,
              reason: failState.allowed ? 'INVALID_CREDENTIALS' : (failState.reason || 'LOCKED'),
              requesterId,
            });
            await conn.end();
            conn = null;
            if (!failState.allowed) {
              res.setHeader('Retry-After', String(failState.retryAfterSec));
              return res.status(429).json({
                success: false,
                code: failState.reason || 'OVERRIDE_LOCKED',
                retryAfterSec: failState.retryAfterSec,
                error: 'Too many failed override attempts. Approval temporarily locked.',
              });
            }
            return res.status(401).json({
              success: false,
              error: 'Approver verification failed.',
            });
          }
          await conn.end();
          conn = null;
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
          if (requesterId && resAuth.user.id === requesterId) {
            return res.status(403).json({
              success: false,
              code: 'SELF_APPROVAL_FORBIDDEN',
              error: 'Self-approval is forbidden. A different authorized approver must sign off.',
            });
          }
          await authThrottleGuard.recordSuccessAsync({
            scope: 'override',
            account: accountKey,
            ip: clientIp,
            deviceFingerprint,
          });
          const overrideToken = issueOverrideToken(
            resAuth.user,
            action,
            branchId || '',
            signingSecret,
            {
              ...(requesterId ? { requestedByStaffId: requesterId } : {}),
              ...(req.body?.targetId ? { targetId: String(req.body.targetId) } : {}),
              ...(req.body?.maxAmount !== undefined ? { maxAmount: Number(req.body.maxAmount) } : {}),
            }
          );
          const weakPin = Boolean(pin && !isStrongSecurityPin(String(pin), resAuth.user.role));
          return res.json({
            success: true,
            overrideToken,
            approver: {
              id: resAuth.user.id,
              name: resAuth.user.name,
              role: resAuth.user.role,
            },
            ...(weakPin
              ? { securityWarning: 'Security-sensitive role should use a 6+ digit non-sequential PIN.' }
              : {}),
          });
        } catch (err: any) {
          if (conn) try { await conn.end(); } catch {}
          if (err instanceof AuthThrottleStoreUnavailableError) {
            return res.status(503).json({ success: false, code: err.code, error: err.message });
          }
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
        const failState = await authThrottleGuard.recordFailureAsync({
          scope: 'override',
          account: accountKey,
          ip: clientIp,
          deviceFingerprint,
          action: actionKey,
        });
        await recordFailedOverrideAuditFirestore(fsDb, {
          account: accountKey,
          action: actionKey,
          branchId: branchKey,
          clientIp,
          reason: failState.allowed ? 'INVALID_CREDENTIALS' : (failState.reason || 'LOCKED'),
          requesterId,
        });
        if (!failState.allowed) {
          res.setHeader('Retry-After', String(failState.retryAfterSec));
          return res.status(429).json({
            success: false,
            code: failState.reason || 'OVERRIDE_LOCKED',
            retryAfterSec: failState.retryAfterSec,
            error: 'Too many failed override attempts. Approval temporarily locked.',
          });
        }
        return res.status(401).json({
          success: false,
          error: 'Approver verification failed.',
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
      if (requesterId && resAuth.user.id === requesterId) {
        return res.status(403).json({
          success: false,
          code: 'SELF_APPROVAL_FORBIDDEN',
          error: 'Self-approval is forbidden. A different authorized approver must sign off.',
        });
      }
      await authThrottleGuard.recordSuccessAsync({
        scope: 'override',
        account: accountKey,
        ip: clientIp,
        deviceFingerprint,
      });
      const overrideToken = issueOverrideToken(
        resAuth.user,
        action,
        branchId || '',
        signingSecret,
        {
          ...(requesterId ? { requestedByStaffId: requesterId } : {}),
          ...(req.body?.targetId ? { targetId: String(req.body.targetId) } : {}),
          ...(req.body?.maxAmount !== undefined ? { maxAmount: Number(req.body.maxAmount) } : {}),
        }
      );
      const weakPin = Boolean(pin && !isStrongSecurityPin(String(pin), resAuth.user.role));
      return res.json({
        success: true,
        overrideToken,
        approver: {
          id: resAuth.user.id,
          name: resAuth.user.name,
          role: resAuth.user.role,
        },
        ...(weakPin
          ? { securityWarning: 'Security-sensitive role should use a 6+ digit non-sequential PIN.' }
          : {}),
      });
    } catch (err: any) {
      if (err instanceof AuthThrottleStoreUnavailableError) {
        return res.status(503).json({ success: false, code: err.code, error: err.message });
      }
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

  app.post('/api/auth/setup-first-admin', apiRateLimiter, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

    const fullName = String(req.body?.fullName || '').trim();
    const username = String(req.body?.username || '').trim().toLowerCase();
    const email = String(req.body?.email || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const password = String(req.body?.password ?? '');
    const confirmPassword = String(req.body?.confirmPassword ?? '');
    const pin = String(req.body?.pin ?? '').trim();
    const confirmPin = String(req.body?.confirmPin ?? '').trim();

    if (fullName.length < 2 || fullName.length > 120) {
      return res.status(400).json({
        success: false,
        committed: false,
        code: 'INVALID_FULL_NAME',
        error: 'Full Name must be between 2 and 120 characters.',
      });
    }
    if (!/^[a-zA-Z0-9._-]{3,64}$/.test(username)) {
      return res.status(400).json({
        success: false,
        committed: false,
        code: 'INVALID_USERNAME',
        error: 'Username must be 3–64 characters and contain only letters, numbers, dots, underscores, or hyphens.',
      });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        success: false,
        committed: false,
        code: 'INVALID_EMAIL',
        error: 'Please enter a valid email address.',
      });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        committed: false,
        code: 'PASSWORD_MISMATCH',
        error: 'Password and Confirm Password do not match.',
      });
    }
    const pwdCheck = validateStrongAdminPassword(password);
    if (!pwdCheck.valid) {
      return res.status(400).json({
        success: false,
        committed: false,
        code: 'WEAK_PASSWORD',
        error: pwdCheck.error || 'Password does not meet security requirements.',
      });
    }
    if (pin !== confirmPin) {
      return res.status(400).json({
        success: false,
        committed: false,
        code: 'PIN_MISMATCH',
        error: 'PIN and Confirm PIN do not match.',
      });
    }
    if (!isStrongSecurityPin(pin, 'super_admin')) {
      return res.status(400).json({
        success: false,
        committed: false,
        code: 'WEAK_PIN',
        error: 'PIN must be at least 6 digits and cannot use repeated or sequential numbers.',
      });
    }

    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    const finalizeCreatedAdmin = (createdUser: {
      id: string;
      username: string;
      name: string;
      role: string;
      assignedLocationId: string;
      sessionVersion?: number;
      email?: string;
      phone?: string;
      active?: boolean;
    }) => {
      const safeUser = {
        id: createdUser.id,
        username: createdUser.username,
        name: createdUser.name,
        role: createdUser.role,
        assignedLocationId: createdUser.assignedLocationId || 'all',
        active: createdUser.active !== false,
        sessionVersion: Number(createdUser.sessionVersion ?? 1) || 1,
        ...(createdUser.email ? { email: createdUser.email } : {}),
        ...(createdUser.phone ? { phone: createdUser.phone } : {}),
      };
      try {
        const expiresAt = Date.now() + SESSION_IDLE_TTL_MS;
        const token = issueSessionTokenForUser(safeUser, signingSecret, { rememberMe: false });
        setSessionCookie(res, token, { rememberMe: false });
        return res.status(201).json({
          success: true,
          committed: true,
          verified: true,
          setupCompleted: true,
          autoLogin: true,
          token,
          user: safeUser,
          rememberMe: false,
          expiresAt,
          idleTimeoutMs: SESSION_IDLE_TTL_MS,
        });
      } catch {
        return res.status(201).json({
          success: true,
          committed: true,
          verified: true,
          setupCompleted: true,
          autoLogin: false,
          user: safeUser,
          code: 'AUTO_LOGIN_FAILED',
          message:
            'Super Admin was created successfully, but automatic login could not be completed. Please log in manually.',
        });
      }
    };

    if (provider === 'firestore') {
      try {
        const fsDb = getFirestoreDb();
        const result = await createFirstSuperAdminFirestoreAtomic({
          db: fsDb,
          fullName,
          username,
          email,
          phone,
          password,
          pin,
        });
        if (!result.ok || !result.user) {
          const statusCode = result.code === 'PARTIALLY_INITIALIZED' ? 409 : 403;
          return res.status(statusCode).json({
            success: false,
            committed: false,
            code: result.code || 'BOOTSTRAP_SEALED',
            error: result.error || 'Initial setup is not available for this database.',
          });
        }
        const verifyRes = await verifyPersistedFirstSuperAdminFirestore({
          db: fsDb,
          staffId: String(result.user.id),
          username: String(result.user.username),
          password,
          pin,
        });
        if (!verifyRes.ok) {
          return res.status(503).json({
            success: false,
            committed: false,
            verified: false,
            setupCompleted: false,
            code: 'ADMIN_VERIFICATION_FAILED',
            diagnosticCode: 'AUTH_CREDENTIAL_LOOKUP_FAILED',
            error:
              'Unable to create Super Admin. Your setup has not been completed. Please check the database connection and try again.',
          });
        }
        return finalizeCreatedAdmin({
          id: String(result.user.id),
          username: String(result.user.username),
          name: String(result.user.name),
          role: String(result.user.role),
          assignedLocationId: String(result.user.assignedLocationId || 'all'),
          sessionVersion: Number(result.user.sessionVersion ?? 1),
          email: result.user.email ? String(result.user.email) : undefined,
          phone: result.user.phone ? String(result.user.phone) : undefined,
          active: true,
        });
      } catch (err: any) {
        if (isFirestoreAdminPermissionError(err)) {
          return res.status(503).json({
            success: false,
            committed: false,
            verified: false,
            setupCompleted: false,
            code: 'FIRESTORE_ADMIN_IAM_REQUIRED',
            diagnosticCode: 'AUTH_DATABASE_UNAVAILABLE',
            error:
              'Unable to create Super Admin. Your setup has not been completed. Please check the database connection and try again.',
          });
        }
        return res.status(503).json({
          success: false,
          committed: false,
          verified: false,
          setupCompleted: false,
          code: 'ADMIN_CREATE_FAILED',
          diagnosticCode: 'AUTH_DATABASE_UNAVAILABLE',
          error:
            'Unable to create Super Admin. Your setup has not been completed. Please check the database connection and try again.',
        });
      }
    }

    // Provider: MySQL
    const cfg = resolveEffectiveMysqlConfig(req, res, 'super_admin');
    if (!cfg) return;
    if (!cfg?.host || (isPrivateOrRestrictedHost(cfg.host, Number(cfg.port || 3306)) && !createConnection)) {
      return res.status(503).json({
        success: false,
        committed: false,
        code: 'MYSQL_CONFIG_UNAVAILABLE',
        diagnosticCode: 'AUTH_CONFIG_UNAVAILABLE',
        error: 'Could not create Super Admin. No changes were committed. Please retry.',
      });
    }

    let conn: mysql.Connection | null = null;
    try {
      conn = await openMySqlConnection(cfg);
      const eligibility = await isMySqlBootstrapEligible(conn);
      if (!eligibility.eligible) {
        await conn.end();
        conn = null;
        const isPartial = String(eligibility.reason || '').includes('staff_users') === false &&
          String(eligibility.reason || '').includes('BOOTSTRAP_ALREADY_INITIALIZED');
        return res.status(isPartial ? 409 : 403).json({
          success: false,
          committed: false,
          code: isPartial ? 'PARTIALLY_INITIALIZED' : 'BOOTSTRAP_SEALED',
          error: eligibility.reason || 'This system is already initialized. Please sign in normally.',
        });
      }

      // Ensure core auth tables exist before transactional admin creation
      await conn.query(
        `CREATE TABLE IF NOT EXISTS staff_users (
          id VARCHAR(64) PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          username VARCHAR(64) UNIQUE NOT NULL,
          role VARCHAR(64) NOT NULL,
          assignedLocationId VARCHAR(64),
          phone VARCHAR(64),
          email VARCHAR(128),
          active TINYINT(1) NOT NULL DEFAULT 1,
          sessionVersion INT NOT NULL DEFAULT 1,
          customPermissions JSON
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      );
      await conn.query(
        `CREATE TABLE IF NOT EXISTS staff_credentials_private (
          staffId VARCHAR(64) PRIMARY KEY,
          username VARCHAR(64) UNIQUE NOT NULL,
          passwordHash VARCHAR(255),
          pinHash VARCHAR(255),
          credentialSalt VARCHAR(128) NOT NULL,
          updatedAt VARCHAR(64) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      );

      const staffId = 'usr_superadmin';
      const upserted = await upsertMySqlStaffWithCredentials({
        conn,
        staffUser: {
          id: staffId,
          name: fullName,
          username,
          role: 'super_admin',
          assignedLocationId: 'all',
          ...(email ? { email } : {}),
          ...(phone ? { phone } : {}),
          active: true,
          sessionVersion: 1,
        },
        password,
        pin,
        sealBootstrap: true,
      });
      // Post-commit server-side persistence & authentication verification
      const [staffRows]: any = await conn.query(
        'SELECT id, role FROM `staff_users` WHERE id = ? LIMIT 1',
        [staffId]
      );
      const [privRows]: any = await conn.query(
        'SELECT passwordHash, pinHash, credentialSalt FROM `staff_credentials_private` WHERE staffId = ? LIMIT 1',
        [staffId]
      );
      const [sealRows]: any = await conn.query(
        'SELECT completed FROM `erp_bootstrap_state` WHERE id = ? LIMIT 1',
        ['singleton']
      );
      const privRow = privRows?.[0];
      const staffOk = staffRows?.[0]?.role === 'super_admin';
      const privOk = Boolean(
        privRow &&
          String(privRow.credentialSalt || '').length > 0 &&
          String(privRow.passwordHash || '').startsWith('scrypt$') &&
          String(privRow.passwordHash || '') !== password &&
          String(privRow.pinHash || '').startsWith('scrypt$') &&
          String(privRow.pinHash || '') !== pin
      );
      const sealOk = Boolean(sealRows?.[0]?.completed === 1 || sealRows?.[0]?.completed === true);
      const authVerify =
        staffOk && privOk && sealOk
          ? await verifyMySqlStaffCredential({ conn, usernameOrId: username, password })
          : { ok: false };

      await conn.end();
      conn = null;

      if (!staffOk || !privOk || !sealOk || !authVerify.ok) {
        return res.status(503).json({
          success: false,
          committed: false,
          verified: false,
          setupCompleted: false,
          code: 'ADMIN_VERIFICATION_FAILED',
          diagnosticCode: 'AUTH_CREDENTIAL_LOOKUP_FAILED',
          error:
            'Unable to create Super Admin. Your setup has not been completed. Please check the database connection and try again.',
        });
      }

      return finalizeCreatedAdmin({
        id: staffId,
        username,
        name: fullName,
        role: 'super_admin',
        assignedLocationId: 'all',
        sessionVersion: upserted.sessionVersion,
        ...(email ? { email } : {}),
        ...(phone ? { phone } : {}),
        active: true,
      });
    } catch (err: any) {
      if (conn) try { await conn.end(); } catch {}
      return res.status(503).json({
        success: false,
        committed: false,
        verified: false,
        setupCompleted: false,
        code: 'ADMIN_CREATE_FAILED',
        diagnosticCode: isLikelyDbConnectivityError(err)
          ? 'AUTH_DATABASE_UNAVAILABLE'
          : 'AUTH_CREDENTIAL_LOOKUP_FAILED',
        error:
          'Unable to create Super Admin. Your setup has not been completed. Please check the database connection and try again.',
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
        const now = Date.now();
        const isRemembered = session.rememberMe === true;
        let refreshedToken: string | undefined;
        let nextExpiresAt = session.exp;
        if (!isRemembered && now - Number(session.lastActivityAt || session.iat || 0) >= SESSION_REFRESH_INTERVAL_MS) {
          nextExpiresAt = now + SESSION_IDLE_TTL_MS;
          refreshedToken = issueSessionTokenForUser(
            {
              id: session.staffId,
              username: session.username,
              name: session.name,
              role: liveStaff.role,
              assignedLocationId: liveStaff.assignedLocationId,
              sessionVersion: liveStaff.sessionVersion,
            },
            signingSecret,
            { rememberMe: false, expOverride: nextExpiresAt }
          );
          setSessionCookie(res, refreshedToken, { rememberMe: false });
        }
        return res.json({
          authenticated: true,
          rememberMe: isRemembered,
          expiresAt: nextExpiresAt,
          idleTimeoutMs: isRemembered ? null : SESSION_IDLE_TTL_MS,
          ...(refreshedToken ? { token: refreshedToken } : {}),
          session: {
            ...session,
            role: liveStaff.role,
            assignedLocationId: liveStaff.assignedLocationId,
            sessionVersion: liveStaff.sessionVersion,
            exp: nextExpiresAt,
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
        const now = Date.now();
        const isRemembered = session.rememberMe === true;
        let refreshedToken: string | undefined;
        let nextExpiresAt = session.exp;
        if (!isRemembered && now - Number(session.lastActivityAt || session.iat || 0) >= SESSION_REFRESH_INTERVAL_MS) {
          nextExpiresAt = now + SESSION_IDLE_TTL_MS;
          refreshedToken = issueSessionTokenForUser(
            {
              id: session.staffId,
              username: session.username,
              name: session.name,
              role: liveCheck.user.role,
              assignedLocationId: liveCheck.user.assignedLocationId,
              sessionVersion: liveCheck.user.sessionVersion,
            },
            signingSecret,
            { rememberMe: false, expOverride: nextExpiresAt }
          );
          setSessionCookie(res, refreshedToken, { rememberMe: false });
        }
        return res.json({
          authenticated: true,
          rememberMe: isRemembered,
          expiresAt: nextExpiresAt,
          idleTimeoutMs: isRemembered ? null : SESSION_IDLE_TTL_MS,
          ...(refreshedToken ? { token: refreshedToken } : {}),
          session: {
            ...session,
            role: liveCheck.user.role,
            assignedLocationId: liveCheck.user.assignedLocationId,
            sessionVersion: liveCheck.user.sessionVersion,
            exp: nextExpiresAt,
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

  app.post('/api/auth/session/refresh', apiRateLimiter, async (req, res) => {
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    const session = extractErpSessionFromRequest(req, signingSecret);
    if (!session) {
      clearSessionCookie(res);
      return res.status(401).json({
        success: false,
        authenticated: false,
        code: 'SESSION_EXPIRED',
        error: 'Session has expired due to inactivity. Please sign in again.',
      });
    }

    const isRemembered = session.rememberMe === true;
    const now = Date.now();
    const issueRefreshed = (liveUser: { role: string; assignedLocationId: string; sessionVersion: number }) => {
      // Remember-me (30-day) sessions verify liveness without silently extending past the original 30-day exp.
      const nextExpiresAt = isRemembered ? session.exp : now + SESSION_IDLE_TTL_MS;
      const refreshedToken = isRemembered
        ? undefined
        : issueSessionTokenForUser(
            {
              id: session.staffId,
              username: session.username,
              name: session.name,
              role: liveUser.role,
              assignedLocationId: liveUser.assignedLocationId,
              sessionVersion: liveUser.sessionVersion,
            },
            signingSecret,
            { rememberMe: false, expOverride: nextExpiresAt }
          );
      if (refreshedToken) {
        setSessionCookie(res, refreshedToken, { rememberMe: false });
      }
      return res.json({
        success: true,
        authenticated: true,
        rememberMe: isRemembered,
        expiresAt: nextExpiresAt,
        idleTimeoutMs: isRemembered ? null : SESSION_IDLE_TTL_MS,
        ...(refreshedToken ? { token: refreshedToken } : {}),
      });
    };

    if (provider === 'firestore') {
      try {
        const fsDb = getFirestoreDb();
        const liveStaff = await resolveFirestoreLiveStaff(fsDb, session.staffId);
        if (!liveStaff) {
          clearSessionCookie(res);
          return res.status(403).json({ success: false, authenticated: false, code: 'ACCOUNT_INVALID_OR_DEACTIVATED' });
        }
        if (Number(session.sessionVersion ?? 1) !== liveStaff.sessionVersion) {
          clearSessionCookie(res);
          return res.status(401).json({ success: false, authenticated: false, code: 'SESSION_REVOKED' });
        }
        return issueRefreshed(liveStaff);
      } catch (err: any) {
        return res.status(503).json({
          success: false,
          authenticated: false,
          code: isFirestoreAdminPermissionError(err) ? 'FIRESTORE_ADMIN_IAM_REQUIRED' : 'AUTH_DB_UNAVAILABLE',
          error: sanitizeServerErrorMessage(err, 'Unable to refresh session with Firestore.'),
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
          clearSessionCookie(res);
          return res.status(liveCheck.statusCode || 401).json({
            success: false,
            authenticated: false,
            code: liveCheck.code || 'SESSION_REVOKED',
          });
        }
        return issueRefreshed(liveCheck.user);
      } catch (err: any) {
        if (conn) try { await conn.end(); } catch {}
        return res.status(503).json({
          success: false,
          authenticated: false,
          code: 'AUTH_DB_UNAVAILABLE',
          error: formatMySqlError(err, cfg),
        });
      }
    }
    return res.status(503).json({
      success: false,
      authenticated: false,
      code: 'AUTH_DB_UNAVAILABLE',
      error: 'MySQL session refresh requires an accessible server-configured MySQL database.',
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
                    duplicate: true,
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
        if (uniqueFabIds.length > 0) {
          const placeholders = uniqueFabIds.map(() => '?').join(', ');
          const [fabRows]: any = await conn.query(
            `SELECT * FROM \`fabrics\` WHERE \`id\` IN (${placeholders})`,
            uniqueFabIds
          );
          for (const rawFab of Array.isArray(fabRows) ? fabRows : []) {
            const fabRow = { ...rawFab };
            for (const k of Object.keys(fabRow)) {
              if (typeof fabRow[k] === 'string' && (fabRow[k].startsWith('{') || fabRow[k].startsWith('['))) {
                try { fabRow[k] = JSON.parse(fabRow[k]); } catch {}
              }
            }
            if (fabRow.id) fabricsById.set(String(fabRow.id), fabRow);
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

        let storeAllowsNegative = false;
        if (storeSettingsRow?.featureModules) {
          try {
            const fm =
              typeof storeSettingsRow.featureModules === 'string'
                ? JSON.parse(storeSettingsRow.featureModules)
                : storeSettingsRow.featureModules;
            storeAllowsNegative = fm?.negativeStockAllowed === true;
          } catch {
            storeAllowsNegative = false;
          }
        } else if (!storeSettingsRow) {
          storeAllowsNegative = await resolveStoreAllowsNegativeStock(conn);
        }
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
          saleChannel: stampedSale.saleChannel || 'RETAIL',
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
          const posChqIssueDate = String(
            chequeRecord.issueDate || stampedSale.date || new Date().toISOString()
          ).slice(0, 10);
          await upsertUniqueChequeSql(conn, {
            ...chequeRecord,
            id: String(chequeRecord.id),
            chequeNumber: String(chequeRecord.chequeNumber).trim(),
            bankName: String(chequeRecord.bankName || '').slice(0, 120),
            amount: reconciled.serverChequeTotal,
            issueDate: posChqIssueDate,
            dueDate: chequeRecord.dueDate || posChqIssueDate,
            status: 'pending',
            type: 'received',
            partyType: 'customer',
            partyId: stampedSale.customerId || chequeRecord.partyId || null,
            partyName: stampedSale.customerName || 'Walk-in',
            bankAccountId: chequeRecord.bankAccountId || null,
            relatedInvoiceOrPo: stampedSale.invoiceNumber || chequeRecord.relatedInvoiceOrPo || null,
            relatedSaleId: stampedSale.id,
            accountingState: stampedSale.customerId ? 'pos_paid_direct' : 'pending_account',
            partyAccountDeltaApplied: stampedSale.customerId ? reconciled.serverChequeTotal : 0,
            locationId: stampedSale.locationId,
            statusHistory: Array.isArray(chequeRecord.statusHistory)
              ? chequeRecord.statusHistory
              : [
                  {
                    timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
                    status: 'pending',
                    actor: session.name || session.username,
                    notes: `Registered at POS (#${stampedSale.invoiceNumber || stampedSale.id})`,
                  },
                ],
            updatedAt: new Date().toISOString(),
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
        if (
          retStatusLower === 'partial_return' ||
          retStatusLower === 'full_return' ||
          retStatusLower === 'fully_returned' ||
          retStatusLower === 'exchanged'
        ) {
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
          saleChannel: normalizeStoredSaleChannel(origSale?.saleChannel),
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
          receiptNumber: referenceNumber || paymentId,
          paymentMode: paymentMode || 'cash',
          referenceNumber: referenceNumber || paymentId,
          description: notes || `Customer AR Payment ${referenceNumber || paymentId}`,
          notes: notes || creditTx?.notes || `Customer AR Payment ${referenceNumber || paymentId}`,
          createdBy: session.name || session.username,
          handledBy: session.name || session.username,
          fromType: creditTx?.fromType || 'customer',
          fromDetails: creditTx?.fromDetails || customerName || 'Customer',
          toType: creditTx?.toType || (bankAccountId ? 'bank_account' : 'cash_drawer'),
          toDetails: creditTx?.toDetails || null,
          bankAccountId: bankAccountId ? String(bankAccountId) : null,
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
          await upsertUniqueChequeSql(conn, {
            ...buildServerVerifiedChequeRecord({
              rawCheque: chequeRecord,
              authoritativeAmount: payAmt,
              locationId,
              partyId: String(customerId),
              partyName: String(customerName || 'Customer'),
              expectedType: 'received',
            }),
            partyType: 'customer',
            issueDate: String(chequeRecord.issueDate || now.slice(0, 10)),
            dueDate: String(chequeRecord.dueDate || now.slice(0, 10)),
            bankAccountId: bankAccountId ? String(bankAccountId) : chequeRecord.bankAccountId || null,
            relatedInvoiceOrPo: referenceNumber || chequeRecord.relatedInvoiceOrPo || null,
            accountingState: 'deducted_on_issue',
            partyAccountDeltaApplied: payAmt,
            linkedCustomerTxId: derivedCreditTxId,
            notes: notes || chequeRecord.notes || null,
            updatedAt: now,
          });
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
    const { idempotencyKey, fabricId, branchId, updates, reason, expectedPricingVersion } = req.body || {};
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
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    const pricingAllowedRoles = ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'accountant'];

    if (provider === 'firestore') {
      await runFirestoreErpTx(
        req,
        res,
        'price_override',
        String(branchId || '').trim(),
        async ({ db: fsDb, session, overrideToken }) => {
          const overrideClaims = overrideToken ? verifyErpToken(overrideToken, signingSecret) as any : undefined;
          if (!pricingAllowedRoles.includes(session.role) && !overrideClaims) {
            throw new RedTeamSecurityError(
              'RBAC_FORBIDDEN',
              `Role "${session.role}" cannot modify authoritative fabric pricing/cost fields.`,
              403
            );
          }
          const cleanIdemp = key.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 128);
          const idempRef = fsDb.collection('syncIdempotencyKeys').doc(cleanIdemp);
          const fabRef = fsDb.collection('fabrics').doc(fabricId);
          return fsDb.runTransaction(async (tx) => {
            const [idempSnap, fabSnap] = await Promise.all([tx.get(idempRef), tx.get(fabRef)]);
            if (idempSnap.exists) {
              return {
                status: 'duplicate_ignored' as const,
                resultDocId: fabricId,
                extra: {
                  duplicate: true,
                  previousValue: idempSnap.data()?.previousValue || {},
                  newValue: idempSnap.data()?.newValue || {},
                },
              };
            }
            if (!fabSnap.exists) {
              throw new RedTeamSecurityError('NOT_FOUND', `Fabric "${fabricId}" not found.`, 404);
            }
            const existing = fabSnap.data() || {};
            const liveBranch = String(existing.locationId || branchId || '').trim();
            if (liveBranch && !userHasBranchAccess(session, liveBranch)) {
              throw new RedTeamSecurityError(
                'BRANCH_SCOPE_DENIED',
                `Operator cannot update pricing for fabric "${fabricId}" belonging to branch "${liveBranch}".`,
                403
              );
            }
            if (
              expectedPricingVersion !== undefined &&
              expectedPricingVersion !== null &&
              Number(existing.pricingVersion || 0) !== Number(expectedPricingVersion)
            ) {
              throw new RedTeamSecurityError(
                'STALE_WRITE_CONFLICT',
                `Fabric "${fabricId}" pricing was modified concurrently (expected v${expectedPricingVersion}, actual v${Number(existing.pricingVersion || 0)}).`,
                409
              );
            }
            const nextPricingVersion = Number(existing.pricingVersion || 0) + 1;
            const previousValue: Record<string, any> = {};
            const newValue: Record<string, any> = {};
            for (const k of patchKeys) {
              previousValue[k] = existing[k] ?? null;
              newValue[k] = updates[k];
            }
            tx.set(
              fabRef,
              { ...newValue, pricingVersion: nextPricingVersion, pricingUpdatedAt: new Date().toISOString() },
              { merge: true }
            );
            const audit = buildImmutableAuditEvent({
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
            });
            tx.set(fsDb.collection('auditEvents').doc(audit.id), audit);
            tx.set(idempRef, {
              id: cleanIdemp,
              operationType: 'fabric_pricing_update',
              resultDocId: fabricId,
              previousValue,
              newValue,
              pricingVersion: nextPricingVersion,
              processedAt: new Date().toISOString(),
            });
            return {
              status: 'applied' as const,
              resultDocId: fabricId,
              extra: {
                previousValue,
                newValue,
                pricingVersion: nextPricingVersion,
                auditEventId: audit.id,
              },
            };
          });
        }
      );
      return;
    }

    await runMySqlErpTx(
      req,
      res,
      'price_override',
      String(branchId || '').trim(),
      key,
      'fabric_pricing_update',
      async (conn, session, overrideClaims) => {
        if (!pricingAllowedRoles.includes(session.role) && !overrideClaims) {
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
        let colSet: Set<string>;
        try {
          const [colRows]: any = await conn.query('SHOW COLUMNS FROM `fabrics`');
          const fields = Array.isArray(colRows) ? colRows.map((c: any) => String(c.Field)).filter(Boolean) : [];
          colSet = fields.length > 0 ? new Set(fields) : new Set(allowedFields);
        } catch {
          colSet = new Set(allowedFields);
        }
        if (
          expectedPricingVersion !== undefined &&
          expectedPricingVersion !== null &&
          Number(existing.pricingVersion || 0) !== Number(expectedPricingVersion)
        ) {
          throw new RedTeamSecurityError(
            'STALE_WRITE_CONFLICT',
            `Fabric "${fabricId}" pricing was modified concurrently (expected v${expectedPricingVersion}, actual v${Number(existing.pricingVersion || 0)}).`,
            409
          );
        }
        const nextPricingVersion = Number(existing.pricingVersion || 0) + 1;
        const previousValue: Record<string, any> = {};
        const newValue: Record<string, any> = {};
        const setClauses: string[] = [];
        const params: any[] = [];
        for (const k of patchKeys) {
          if (!colSet.has(k)) continue;
          previousValue[k] = existing[k] ?? null;
          const v = updates[k];
          newValue[k] = v;
          setClauses.push(`\`${k}\` = ?`);
          params.push(typeof v === 'object' && v !== null ? JSON.stringify(v) : v);
        }
        if (colSet.has('pricingVersion')) {
          setClauses.push('`pricingVersion` = ?');
          params.push(nextPricingVersion);
        }
        if (colSet.has('pricingUpdatedAt')) {
          setClauses.push('`pricingUpdatedAt` = ?');
          params.push(new Date().toISOString());
        }
        if (setClauses.length > 0) {
          params.push(fabricId);
          await conn.query(`UPDATE \`fabrics\` SET ${setClauses.join(', ')} WHERE id = ?`, params);
        }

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
            pricingVersion: nextPricingVersion,
            auditEventId: audit.id,
          },
        };
      }
    );
  });

  // Helper utilities for authoritative master-data endpoints (fabrics / customers / credit limit / suppliers)
  const sanitizePlainForDb = (obj: Record<string, any>): Record<string, any> => {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj || {})) {
      if (v === undefined) continue;
      if (Array.isArray(v)) {
        out[k] = v.map((item) =>
          item && typeof item === 'object' && !Array.isArray(item) ? sanitizePlainForDb(item) : item
        );
      } else if (v && typeof v === 'object') {
        out[k] = sanitizePlainForDb(v);
      } else {
        out[k] = v;
      }
    }
    return out;
  };
  const isSafeMasterDocId = (raw: any): boolean =>
    typeof raw === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(raw);
  const CANONICAL_MYSQL_COLS: Record<string, string[]> = {
    fabrics: [
      'id', 'code', 'barcode', 'name', 'category', 'weave', 'color', 'colorHex',
      'widthInches', 'gsm', 'rollId', 'batchNumber', 'unit', 'costPrice',
      'retailPrice', 'offerPrice', 'wholesalePrice', 'minWholesaleQty',
      'taxRatePercent', 'discountType', 'discountValue', 'locationId',
      'hsnCode', 'featuredImage', 'description', 'stockByLocation', 'variants',
      'barcodePriceVariants', 'sameBarcodeMultiPrice',
    ],
    customers: [
      'id', 'name', 'phone', 'email', 'loyaltyPoints', 'creditLimit',
      'outstandingBalance', 'totalPurchases',
    ],
    customer_credit_accounts: [
      'customerId', 'customerName', 'customerPhone', 'creditLimit',
      'creditPeriodDays', 'totalCreditSales', 'totalPaymentsReceived',
      'outstandingBalance', 'isBlocked', 'lastPaymentDate', 'lastPaymentAmount',
    ],
    suppliers: [
      'id', 'name', 'companyName', 'category', 'locationId', 'contactPerson', 'phone', 'email',
      'city', 'address', 'taxNumber', 'bankDetails', 'paymentTermsDays', 'notes', 'status',
      'totalPurchases', 'paidAmount', 'outstandingPayable',
    ],
    store_settings: ['id', 'featureModules', 'settingsJson', 'updatedAt'],
    locations: ['id', 'name', 'code', 'type', 'address', 'phone', 'taxNumber', 'email', 'managerName', 'branchSettings'],
    warehouse_locations: ['id', 'code', 'name', 'nodeType', 'purposeType', 'parentId', 'branchId', 'active', 'pathLabel'],
    chart_of_accounts: ['id', 'code', 'name', 'classification', 'normalBalance', 'parentAccountId', 'isControlAccount', 'controlType', 'isSystemLocked', 'active', 'branchId'],
    fiscal_periods: ['id', 'code', 'name', 'startDate', 'endDate', 'status', 'closedAt', 'closedBy', 'closingJournalEntryId'],
    staff_users: ['id', 'name', 'username', 'role', 'assignedLocationId', 'phone', 'email', 'active', 'sessionVersion', 'customPermissions'],
    customer_credit_txs: [
      'id', 'customerId', 'locationId', 'saleId', 'invoiceNumber', 'receiptNumber', 'date', 'type',
      'amount', 'balanceAfter', 'paymentMode', 'referenceNumber', 'description', 'createdBy',
      'handledBy', 'fromType', 'fromDetails', 'toType', 'toDetails', 'bankAccountId', 'notes',
    ],
    supplier_transactions: [
      'id', 'supplierId', 'supplierName', 'locationId', 'date', 'type', 'amount', 'paymentMethod',
      'referenceNumber', 'createdBy', 'notes', 'itemsSummary', 'lineItems', 'vendorReturnId',
    ],
    inward_purchase_orders: ['id', 'poNumber', 'supplierId', 'supplierName', 'locationId', 'date', 'subtotal', 'taxTotal', 'grandTotal', 'status', 'items'],
    goods_received_notes: ['id', 'grnNumber', 'purchaseOrderId', 'poNumber', 'supplierId', 'supplierName', 'locationId', 'date', 'totalAcceptedAmount', 'status', 'items'],
    returns: ['id', 'returnNumber', 'originalSaleId', 'originalInvoiceNumber', 'locationId', 'date', 'type', 'taxReversedTotal', 'totalRefundValue', 'differenceAmount', 'settlementMethod', 'saleChannel', 'returnedItems'],
    return_vouchers: ['id', 'voucherNumber', 'originalInvoiceNumber', 'originLocationId', 'originLocationName', 'totalCreditAmount', 'remainingBalance', 'status', 'issuedAt'],
    cheques: [
      'id', 'chequeNumber', 'type', 'partyId', 'partyName', 'partyType', 'locationId', 'amount',
      'status', 'issueDate', 'dueDate', 'receivedOrIssuedDate', 'expectedDepositDate',
      'clearedDate', 'bouncedDate', 'bounceReason', 'bankName', 'branchName', 'accountReference',
      'isOwnCheque', 'originalOwnerName', 'originalOwnerAccount',
      'bankAccountId', 'relatedInvoiceOrPo', 'relatedSaleId', 'notes', 'accountingState',
      'partyAccountDeltaApplied', 'linkedCustomerTxId', 'linkedSupplierTxId', 'isThirdPartyEndorsed',
      'endorsedToSupplierId', 'endorsedToSupplierName', 'endorsedDate', 'endorsedBy', 'endorsedNotes',
      'endorsedAccountingState', 'endorsedSupplierDeltaApplied', 'endorsedSupplierTxId',
      'bankBalanceApplied', 'isArchived', 'archivedAt', 'archivedBy', 'replacedByChequeId',
      'reminderEnabled', 'reminderDate', 'reminderDaysBefore', 'reminderNotes',
      'reminderConfigJson', 'attachmentsJson', 'statusHistory', 'updatedAt',
    ],
    cash_transactions: ['id', 'locationId', 'shiftId', 'date', 'timestamp', 'type', 'category', 'amount', 'description', 'referenceId', 'paymentMode', 'performedBy', 'handledBy', 'fromType'],
    pos_shifts: ['id', 'shiftNumber', 'operatorId', 'operatorName', 'cashierId', 'locationId', 'status', 'openingFloat', 'cashSales', 'cardSales', 'creditSales', 'chequeSales', 'totalSalesAmount', 'expectedCashAtClose', 'totalBillsProcessed', 'cashRefunds', 'cashExpenses', 'nonSaleCashIn', 'openedAt', 'closedAt'],
    bank_accounts: ['id', 'bankName', 'accountName', 'accountNumber', 'accountType', 'branch', 'currency', 'locationId', 'balance', 'currentBalance'],
    stock_transfer_notes: ['id', 'stnNumber', 'sourceLocationId', 'destinationLocationId', 'status', 'inTransitDispatched', 'inTransitDispatchedAt', 'inTransitTotalCost', 'receiptConfirmedAt', 'dispatchedAt', 'receivedAt', 'items'],
    stock_transfers: ['id', 'transferNumber', 'fromLocationId', 'toLocationId', 'status', 'date', 'items', 'notes', 'createdBy'],
    tailoring_orders: ['id', 'orderNumber', 'customerId', 'customerName', 'locationId', 'linkedFabricId', 'fabricMetersConsumed', 'metersConsumed', 'bookingDate', 'status', 'actualMaterialCost', 'materialUnitCostAtConsumption', 'materialConsumedMovementId'],
    inter_branch_settlements: ['id', 'originLocationId', 'returningLocationId', 'fromLocationId', 'toLocationId', 'amount', 'status', 'referenceId', 'createdBy', 'date'],
    hand_exchanges: [
      'id', 'locationId', 'partyName', 'partyPhone', 'type', 'direction', 'amount', 'settledAmount',
      'status', 'date', 'dueDate', 'expectedReturnDate', 'purpose', 'notes', 'settlementNotes', 'handledBy',
    ],
    system_alerts: ['id', 'sourceType', 'category', 'severity', 'status', 'title', 'summary', 'locationId'],
    pricing_rules: ['id', 'name', 'locationId', 'active', 'priority', 'rulesPayload'],
    fabric_remnants: ['id', 'fabricId', 'locationId', 'lengthMeters', 'totalDiscountedPrice'],
    branch_chats: ['id', 'locationId', 'customerName', 'message', 'timestamp'],
    float_discrepancy_alerts: ['id', 'locationId', 'shiftId', 'amount', 'status'],
    day_closing_reports: ['id', 'locationId', 'date', 'totalSales', 'closedBy'],
    purchase_orders: ['id', 'poNumber', 'supplierId', 'locationId', 'totalAmount', 'status'],
    wholesale_orders: ['id', 'orderNumber', 'customerId', 'locationId', 'totalAmount', 'status'],
    whatsapp_notifications: [
      'id', 'locationId', 'customerId', 'supplierId', 'customerName', 'phoneNumber', 'type',
      'status', 'provider', 'externalMessageId', 'campaignId', 'crmRuleId', 'templateKey',
      'referenceId', 'messageText', 'errorMessage', 'waLinkUrl', 'sentBy', 'sentAt',
      'deliveredAt', 'createdOffline',
    ],
    whatsapp_campaigns: [
      'id', 'name', 'locationId', 'templateKey', 'messageTemplate', 'audienceSegment',
      'audienceFilterCity', 'recipientCount', 'sentCount', 'failedCount', 'queuedOfflineCount',
      'status', 'provider', 'scheduledAt', 'createdAt', 'completedAt', 'createdBy',
      'recipientsSummary',
    ],
    whatsapp_crm_rules: [
      'id', 'name', 'triggerType', 'enabled', 'daysOffset', 'cooldownDays', 'cooldownHours',
      'minAmountThreshold', 'templateKey', 'customMessageTemplate', 'locationId', 'lastRunAt',
      'lastDispatchedCount', 'updatedAt',
    ],
    whatsapp_provider_secrets: [
      'id', 'metaAccessToken', 'twilioAuthToken', 'customWebhookSecret', 'updatedAt', 'updatedBy',
    ],
    supplier_payment_reminders: [
      'id', 'supplierId', 'supplierName', 'locationId', 'amount', 'dueDate', 'nextDueDate',
      'specificDate', 'reminderType', 'recurrencePattern', 'recurringFrequency', 'recurringDay',
      'invoiceOrPoRef', 'status', 'notes', 'createdAt',
    ],
    vendor_returns: [
      'id', 'returnNumber', 'debitNoteNumber', 'supplierId', 'supplierName', 'date', 'locationId',
      'locationName', 'purchaseOrderId', 'originalBillNumber', 'items', 'totalMeters', 'subtotal',
      'taxAdjustment', 'totalDebitAmount', 'status', 'settlementType', 'transporterName',
      'trackingOrDocketNumber', 'notes', 'createdBy',
    ],
    terminal_sessions: ['uid', 'staffId', 'username', 'role', 'assignedLocationId', 'updatedAt'],
  };
  const getTableCols = async (conn: mysql.Connection, table: string): Promise<Set<string>> => {
    try {
      const [rows]: any = await conn.query(`SHOW COLUMNS FROM \`${table}\``);
      if (Array.isArray(rows)) {
        const fields = rows.map((r: any) => String(r.Field)).filter(Boolean);
        return new Set<string>(fields);
      }
    } catch (err: any) {
      if (err?.code === 'ER_NO_SUCH_TABLE' || err?.errno === 1146) {
        return new Set<string>();
      }
      // Fallback for in-memory SQL harnesses without SHOW COLUMNS support
    }
    return new Set<string>(CANONICAL_MYSQL_COLS[table] || []);
  };
  const upsertMysqlFiltered = async (
    conn: mysql.Connection,
    table: string,
    colSet: Set<string>,
    row: Record<string, any>,
    isUpdate: boolean,
    pkCol = 'id'
  ): Promise<void> => {
    const entries = Object.entries(row).filter(([k, v]) => colSet.has(k) && v !== undefined);
    if (entries.length === 0) return;
    if (isUpdate) {
      const upd = entries.filter(([k]) => k !== pkCol);
      if (upd.length === 0) return;
      const setSql = upd.map(([k]) => `\`${k}\` = ?`).join(', ');
      const vals = upd.map(([, v]) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : v));
      vals.push(row[pkCol]);
      await conn.query(`UPDATE \`${table}\` SET ${setSql} WHERE \`${pkCol}\` = ?`, vals);
    } else {
      const colsSql = entries.map(([k]) => `\`${k}\``).join(', ');
      const phSql = entries.map(() => '?').join(', ');
      const vals = entries.map(([, v]) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : v));
      await conn.query(`INSERT INTO \`${table}\` (${colsSql}) VALUES (${phSql})`, vals);
    }
  };

  const MASTER_FABRIC_ROLES = ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager'];
  const PROTECTED_FABRIC_UPDATE_FIELDS = new Set([
    'stockByLocation',
    'costPrice',
    'avgUnitCost',
    'purchasePrice',
    'lastPurchasePrice',
    'landedCost',
    'unitCost',
    'purchaseCost',
    'purchaseBillRef',
    'retailPrice',
    'offerPrice',
    'wholesalePrice',
    'minWholesaleQty',
    'taxRatePercent',
    'discountType',
    'discountValue',
    'sameBarcodeMultiPrice',
    'barcodePriceVariants',
    'colorSizeVariants',
    'supplierId',
    'supplier',
    'supplierName',
    'vendorCode',
    'millContact',
    'sourcingNotes',
    'sourcingInfo',
    'marginPercent',
    'averageCost',
    'inventoryValue',
    'stockBalances',
    'costSnapshots',
    'stockValuation',
    'totalValuation',
    'pricingVersion',
    'pricingUpdatedAt',
    'barcode',
    'priceOptions',
    'variants',
    'locationId',
  ]);
  const PROTECTED_CUSTOMER_FIN_KEYS = new Set([
    'outstandingBalance',
    'creditLimit',
    'totalPurchases',
    'totalPaid',
    'loyaltyPoints',
    'storeCreditBalance',
    'creditBalance',
    'totalCreditSales',
    'totalPaymentsReceived',
    'outstandingAmount',
    'balance',
    'arBalance',
    'accountingTotals',
    'lifetimeValue',
    'lastPaymentRef',
    'lastSaleRef',
  ]);
  const PROTECTED_SUPPLIER_FIN_KEYS = new Set([
    'outstandingPayable',
    'paidAmount',
    'totalPurchases',
    'lastPaymentRef',
    'supplierTransactionRefs',
    'balance',
    'apBalance',
    'creditBalance',
    'totalPayments',
    'totalReturns',
    'totalDebitNotes',
    'accountingTotals',
  ]);

  // POST /api/erp/fabrics/save — Authoritative create or profile/image update (single or bulk)
  app.post('/api/erp/fabrics/save', apiRateLimiter, async (req, res) => {
    const rawList: any[] = Array.isArray(req.body?.fabrics)
      ? req.body.fabrics
      : req.body?.fabric && typeof req.body.fabric === 'object'
      ? [req.body.fabric]
      : [];
    const allowPartialProfile = Boolean(req.body?.profileOnly);
    const idempotencyKey = String(req.body?.idempotencyKey || `fab_save_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

    if (rawList.length === 0 || rawList.length > 100) {
      return res.status(400).json({
        success: false,
        code: 'VALIDATION_FAILED',
        error: 'Provide fabric object or fabrics[] array (1-100 items).',
      });
    }
    for (const f of rawList) {
      if (!f || !isSafeMasterDocId(f.id)) {
        return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'Each fabric requires a valid id.' });
      }
      if (!f.name || typeof f.name !== 'string' || !f.name.trim()) {
        return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: `Fabric "${f.id}" requires a non-empty name.` });
      }
    }

    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    const requestedBranch = String(req.body?.branchId || rawList[0]?.locationId || '').trim();

    const validateFabricStock = (stockObj: any, session: ErpSessionUser): Record<string, number> => {
      const safe: Record<string, number> = {};
      if (!stockObj || typeof stockObj !== 'object' || Array.isArray(stockObj)) return safe;
      for (const [bId, qtyRaw] of Object.entries(stockObj)) {
        if (!isSafeMasterDocId(bId)) continue;
        if (!userHasBranchAccess(session, bId)) {
          throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cannot initialize stock for unauthorized branch "${bId}".`, 403);
        }
        const n = Number(qtyRaw);
        if (!Number.isFinite(n) || n < 0) {
          throw new RedTeamSecurityError('INVALID_STOCK', `Initial stock for branch "${bId}" must be a non-negative finite number.`, 400);
        }
        safe[bId] = n;
      }
      return safe;
    };

    const prepareFabricWrite = (
      item: Record<string, any>,
      existing: Record<string, any> | null,
      session: ErpSessionUser
    ): { payload: Record<string, any>; isUpdate: boolean; targetBranch: string } => {
      const isUpdate = Boolean(existing);
      const targetBranch = String(existing?.locationId || item.locationId || requestedBranch || '').trim();
      if (targetBranch && !userHasBranchAccess(session, targetBranch)) {
        throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cannot modify fabric "${item.id}" in branch "${targetBranch}".`, 403);
      }
      if (!MASTER_FABRIC_ROLES.includes(session.role)) {
        throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot create or edit fabric catalog records.`, 403);
      }
      const clean = sanitizePlainForDb(item);
      if (isUpdate) {
        if (allowPartialProfile) {
          for (const pk of PROTECTED_FABRIC_UPDATE_FIELDS) {
            delete clean[pk];
          }
        } else {
          const touched = Object.keys(clean).find((k) => {
            if (!PROTECTED_FABRIC_UPDATE_FIELDS.has(k)) return false;
            return JSON.stringify(clean[k] ?? null) !== JSON.stringify(existing?.[k] ?? null);
          });
          if (touched) {
            throw new RedTeamSecurityError(
              'MUTATION_VIA_ATOMIC_ERP_ONLY',
              `Authoritative fabric field "${touched}" cannot be changed via /api/erp/fabrics/save. Use /api/erp/fabrics/pricing or /api/erp/stock/adjust.`,
              400
            );
          }
          for (const pk of PROTECTED_FABRIC_UPDATE_FIELDS) {
            delete clean[pk];
          }
        }
        if (existing?.locationId) clean.locationId = existing.locationId;
        return { payload: clean, isUpdate: true, targetBranch };
      }

      // Create: validate initial stock & non-negative pricing fields
      clean.stockByLocation = validateFabricStock(clean.stockByLocation, session);
      for (const nf of ['costPrice', 'retailPrice', 'offerPrice', 'wholesalePrice', 'minWholesaleQty', 'taxRatePercent', 'discountValue', 'widthInches', 'gsm']) {
        if (clean[nf] !== undefined) {
          const num = clean[nf] === '' || clean[nf] === null ? 0 : Number(clean[nf]);
          if (!Number.isFinite(num) || num < 0) {
            throw new RedTeamSecurityError('INVALID_PRICE', `Field "${nf}" must be a non-negative finite number.`, 400);
          }
          clean[nf] = num;
        }
      }
      if (!clean.locationId && session.role !== 'super_admin' && session.assignedLocationId) {
        clean.locationId = session.assignedLocationId;
      }
      return { payload: clean, isUpdate: false, targetBranch: String(clean.locationId || targetBranch || '') };
    };

    if (provider === 'firestore') {
      await runFirestoreErpTx(req, res, undefined, requestedBranch, async ({ db: fsDb, session }) => {
        if (!MASTER_FABRIC_ROLES.includes(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot create or edit fabric catalog records.`, 403);
        }
        return fsDb.runTransaction(async (tx) => {
          const refs = rawList.map((f) => fsDb.collection('fabrics').doc(String(f.id)));
          const snaps = await Promise.all(refs.map((r) => tx.get(r)));
          const prepared: Array<{ ref: any; payload: Record<string, any>; isUpdate: boolean; id: string }> = [];
          const openingCandidates: Array<{
            fabricId: string;
            branchId: string;
            whId: string;
            balanceId: string;
            qty: number;
            unitCost: number;
            ref: any;
          }> = [];
          const savedIds: string[] = [];
          for (let i = 0; i < rawList.length; i += 1) {
            const existing = snaps[i].exists ? (snaps[i].data() || {}) : null;
            const { payload, isUpdate } = prepareFabricWrite(rawList[i], existing, session);
            const fabId = String(rawList[i].id);
            prepared.push({ ref: refs[i], payload, isUpdate, id: fabId });
            savedIds.push(fabId);
            if (!isUpdate && payload.stockByLocation && typeof payload.stockByLocation === 'object') {
              const unitCost = Math.max(0, Number(payload.costPrice || 0) || 0);
              for (const [bId, qtyRaw] of Object.entries(payload.stockByLocation)) {
                const qty = Number(qtyRaw);
                if (!Number.isFinite(qty) || qty <= 0) continue;
                const whId = getDefaultWarehouseId(bId, 'showroom');
                const balanceId = `${fabId}__base__${whId}`;
                openingCandidates.push({
                  fabricId: fabId,
                  branchId: bId,
                  whId,
                  balanceId,
                  qty: roundQty(qty),
                  unitCost,
                  ref: fsDb.collection('stockBalances').doc(balanceId),
                });
              }
            }
          }
          // Firestore transaction rule: read all balance docs BEFORE any tx.set()
          const balSnaps = openingCandidates.length > 0
            ? await Promise.all(openingCandidates.map((c) => tx.get(c.ref)))
            : [];
          const nowIso = new Date().toISOString();
          for (const entry of prepared) {
            tx.set(entry.ref, entry.payload, { merge: entry.isUpdate });
          }
          let initializedBalances = 0;
          for (let i = 0; i < openingCandidates.length; i += 1) {
            if (balSnaps[i]?.exists) continue;
            const c = openingCandidates[i];
            const totalValuation = roundMoney(c.qty * c.unitCost);
            tx.set(c.ref, {
              id: c.balanceId,
              fabricId: c.fabricId,
              variantId: 'base',
              branchId: c.branchId,
              warehouseLocationId: c.whId,
              onHandQty: c.qty,
              reservedQty: 0,
              inTransitQty: 0,
              availableQty: c.qty,
              avgUnitCost: c.unitCost,
              totalValuation,
              updatedAt: nowIso,
            });
            const movId = `mov_open_${c.fabricId}_${c.branchId}_${Date.now().toString(36)}_${i}`;
            tx.set(fsDb.collection('stockMovements').doc(movId), {
              id: movId,
              movementNumber: `OPN-${c.fabricId.slice(-6).toUpperCase()}-${i + 1}`,
              timestamp: nowIso,
              fabricId: c.fabricId,
              variantId: 'base',
              branchId: c.branchId,
              toWarehouseLocationId: c.whId,
              deltaQty: c.qty,
              balanceAfter: c.qty,
              movementType: 'opening_stock',
              unitCostAtEvent: c.unitCost,
              totalCostImpact: totalValuation,
              referenceDocType: 'initial_stock_seeding',
              referenceDocId: c.fabricId,
              reason: 'Initial opening stock balance on fabric creation',
              actorId: session.staffId,
              actorName: session.name || session.username,
              idempotencyKey: `opening_fab_${c.fabricId}_${c.branchId}`,
            });
            initializedBalances += 1;
          }
          const audit = buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: requestedBranch || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
            action: rawList.length > 1 ? 'FABRICS_BULK_SAVED' : 'FABRIC_SAVED',
            targetEntity: 'fabrics',
            targetId: savedIds[0],
            newValue: { count: savedIds.length, ids: savedIds.slice(0, 20), initializedBalances },
            reason: `Authoritative fabric catalog save (${savedIds.length})`,
          });
          tx.set(fsDb.collection('auditEvents').doc(audit.id), audit);
          return {
            status: 'applied' as const,
            resultDocId: savedIds[0],
            extra: { savedCount: savedIds.length, savedIds, initializedBalances, auditEventId: audit.id },
          };
        });
      });
      return;
    }

    await runMySqlErpTx(req, res, undefined, requestedBranch, idempotencyKey, 'fabric_save', async (conn, session) => {
      if (!MASTER_FABRIC_ROLES.includes(session.role)) {
        throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot create or edit fabric catalog records.`, 403);
      }
      const colSet = await getTableCols(conn, 'fabrics');
      const savedIds: string[] = [];
      let initializedBalances = 0;
      for (const item of rawList) {
        const fabId = String(item.id);
        const [rows]: any = await conn.query('SELECT * FROM `fabrics` WHERE id = ? LIMIT 1 FOR UPDATE', [fabId]);
        const existing = rows?.[0] ? parseRowJsonFields(rows[0]) : null;
        const { payload, isUpdate } = prepareFabricWrite(item, existing, session);
        await upsertMysqlFiltered(conn, 'fabrics', colSet, payload, isUpdate, 'id');
        savedIds.push(fabId);
        // Auto-initialize opening stock_balances & stock_movements on fabric creation
        if (!isUpdate && payload.stockByLocation && typeof payload.stockByLocation === 'object') {
          const unitCost = Math.max(0, Number(payload.costPrice || 0) || 0);
          let lineIdx = 0;
          for (const [bId, qtyRaw] of Object.entries(payload.stockByLocation)) {
            const qty = Number(qtyRaw);
            if (!Number.isFinite(qty) || qty <= 0) continue;
            const whId = getDefaultWarehouseId(bId, 'showroom');
            const balanceId = `${fabId}__base__${whId}`;
            const [balRows]: any = await conn.query(
              'SELECT id FROM `stock_balances` WHERE id = ? LIMIT 1 FOR UPDATE',
              [balanceId]
            );
            if (balRows?.[0]) continue;
            await applyStockMovementSql(conn, {
              fabricId: fabId,
              variantId: 'base',
              branchId: bId,
              warehouseLocationId: whId,
              deltaQty: roundQty(qty),
              unitCostIncoming: unitCost,
              movementType: 'opening_stock',
              referenceDocType: 'initial_stock_seeding',
              referenceDocId: fabId,
              reason: 'Initial opening stock balance on fabric creation',
              actorId: session.staffId,
              actorName: session.name || session.username,
              idempotencyKey: `opening_fab_${fabId}_${bId}`,
              lineIndex: lineIdx++,
              allowUninitializedBalance: true,
            });
            initializedBalances += 1;
          }
        }
      }
      const audit = await insertAuditEventSql(
        conn,
        buildImmutableAuditEvent({
          actorId: session.staffId,
          actorName: session.name || session.username,
          actorRole: session.role,
          branchId: requestedBranch || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
          action: rawList.length > 1 ? 'FABRICS_BULK_SAVED' : 'FABRIC_SAVED',
          targetEntity: 'fabrics',
          targetId: savedIds[0],
          newValue: { count: savedIds.length, ids: savedIds.slice(0, 20), initializedBalances },
          reason: `Authoritative fabric catalog save (${savedIds.length})`,
        })
      );
      return { docId: savedIds[0], extra: { savedCount: savedIds.length, savedIds, initializedBalances, auditEventId: audit.id } };
    });
  });

  // POST /api/erp/inventory/backfill-opening — Idempotent non-destructive initializer for missing stock_balances
  app.post('/api/erp/inventory/backfill-opening', apiRateLimiter, async (req, res) => {
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    const idempotencyKey = String(req.body?.idempotencyKey || `opening_backfill_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

    if (provider === 'firestore') {
      await runFirestoreErpTx(req, res, undefined, '', async ({ db: fsDb, session }) => {
        if (!MASTER_FABRIC_ROLES.includes(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot run opening stock backfill.`, 403);
        }
        const fabSnap = await fsDb.collection('fabrics').get();
        const balSnap = await fsDb.collection('stockBalances').get();
        const existingBalIds = new Set<string>(balSnap.docs.map((d) => d.id));
        const toCreate: Array<{
          balanceId: string;
          fabricId: string;
          branchId: string;
          whId: string;
          qty: number;
          unitCost: number;
          totalValuation: number;
        }> = [];
        let skippedCount = 0;

        for (const docSnap of fabSnap.docs) {
          const fab = { id: docSnap.id, ...(docSnap.data() || {}) } as Record<string, any>;
          const stockMap = fab.stockByLocation;
          if (!stockMap || typeof stockMap !== 'object' || Array.isArray(stockMap)) continue;
          const unitCost = Math.max(0, Number(fab.costPrice || 0) || 0);
          for (const [bId, qtyRaw] of Object.entries(stockMap)) {
            if (!isSafeMasterDocId(bId)) continue;
            if (!userHasBranchAccess(session, bId)) continue;
            const qty = Number(qtyRaw);
            if (!Number.isFinite(qty) || qty <= 0) continue;
            const whId = getDefaultWarehouseId(bId, 'showroom');
            const balanceId = `${fab.id}__base__${whId}`;
            if (existingBalIds.has(balanceId)) {
              skippedCount += 1;
              continue;
            }
            const roundedQty = roundQty(qty);
            toCreate.push({
              balanceId,
              fabricId: String(fab.id),
              branchId: bId,
              whId,
              qty: roundedQty,
              unitCost,
              totalValuation: roundMoney(roundedQty * unitCost),
            });
            existingBalIds.add(balanceId);
          }
        }

        const CHUNK = 150;
        const initializedIds: string[] = [];
        const nowIso = new Date().toISOString();
        for (let offset = 0; offset < toCreate.length; offset += CHUNK) {
          const slice = toCreate.slice(offset, offset + CHUNK);
          await fsDb.runTransaction(async (tx) => {
            const refs = slice.map((c) => fsDb.collection('stockBalances').doc(c.balanceId));
            const snaps = await Promise.all(refs.map((r) => tx.get(r)));
            for (let i = 0; i < slice.length; i += 1) {
              if (snaps[i]?.exists) {
                skippedCount += 1;
                continue;
              }
              const c = slice[i];
              tx.set(refs[i], {
                id: c.balanceId,
                fabricId: c.fabricId,
                variantId: 'base',
                branchId: c.branchId,
                warehouseLocationId: c.whId,
                onHandQty: c.qty,
                reservedQty: 0,
                inTransitQty: 0,
                availableQty: c.qty,
                avgUnitCost: c.unitCost,
                totalValuation: c.totalValuation,
                updatedAt: nowIso,
              });
              const movId = `mov_bf_${c.fabricId}_${c.branchId}`;
              tx.set(fsDb.collection('stockMovements').doc(movId), {
                id: movId,
                movementNumber: `OPN-BF-${c.fabricId.slice(-6).toUpperCase()}`,
                timestamp: nowIso,
                fabricId: c.fabricId,
                variantId: 'base',
                branchId: c.branchId,
                toWarehouseLocationId: c.whId,
                deltaQty: c.qty,
                balanceAfter: c.qty,
                movementType: 'opening_stock',
                unitCostAtEvent: c.unitCost,
                totalCostImpact: c.totalValuation,
                referenceDocType: 'opening_backfill',
                referenceDocId: c.fabricId,
                reason: 'Non-destructive opening stock balance backfill',
                actorId: session.staffId,
                actorName: session.name || session.username,
                idempotencyKey: `opening_bf_${c.fabricId}_${c.branchId}`,
              });
              initializedIds.push(c.balanceId);
            }
          });
        }
        const initializedCount = initializedIds.length;
        const audit = buildImmutableAuditEvent({
          actorId: session.staffId,
          actorName: session.name || session.username,
          actorRole: session.role,
          branchId: session.role === 'super_admin' ? 'all' : session.assignedLocationId,
          action: 'OPENING_STOCK_BACKFILLED',
          targetEntity: 'stockBalances',
          targetId: initializedIds[0] || 'none',
          newValue: { initializedCount, skippedCount },
          reason: `Backfilled ${initializedCount} missing opening stock balances`,
        });
        await fsDb.runTransaction(async (tx) => {
          tx.set(fsDb.collection('auditEvents').doc(audit.id), audit);
        });
        return {
          status: 'applied' as const,
          resultDocId: initializedIds[0] || 'none',
          extra: { initializedCount, skippedCount, initializedIds: initializedIds.slice(0, 50), auditEventId: audit.id },
        };
      });
      return;
    }

    await runMySqlErpTx(req, res, undefined, '', idempotencyKey, 'opening_stock_backfill', async (conn, session) => {
      if (!MASTER_FABRIC_ROLES.includes(session.role)) {
        throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot run opening stock backfill.`, 403);
      }
      const [fabRows]: any = await conn.query('SELECT * FROM `fabrics`');
      const fabs = (Array.isArray(fabRows) ? fabRows : []).map((r: any) => parseRowJsonFields(r));
      let initializedCount = 0;
      let skippedCount = 0;
      const initializedIds: string[] = [];

      for (const fab of fabs) {
        const stockMap = fab.stockByLocation;
        if (!stockMap || typeof stockMap !== 'object' || Array.isArray(stockMap)) continue;
        const unitCost = Math.max(0, Number(fab.costPrice || 0) || 0);
        let lineIdx = 0;
        for (const [bId, qtyRaw] of Object.entries(stockMap)) {
          if (!isSafeMasterDocId(bId)) continue;
          if (!userHasBranchAccess(session, bId)) continue;
          const qty = Number(qtyRaw);
          if (!Number.isFinite(qty) || qty <= 0) continue;
          const whId = getDefaultWarehouseId(bId, 'showroom');
          const balanceId = `${fab.id}__base__${whId}`;
          const [balRows]: any = await conn.query(
            'SELECT id FROM `stock_balances` WHERE id = ? LIMIT 1 FOR UPDATE',
            [balanceId]
          );
          if (balRows?.[0]) {
            skippedCount += 1;
            continue;
          }
          await applyStockMovementSql(conn, {
            fabricId: String(fab.id),
            variantId: 'base',
            branchId: bId,
            warehouseLocationId: whId,
            deltaQty: roundQty(qty),
            unitCostIncoming: unitCost,
            movementType: 'opening_stock',
            referenceDocType: 'opening_backfill',
            referenceDocId: String(fab.id),
            reason: 'Non-destructive opening stock balance backfill',
            actorId: session.staffId,
            actorName: session.name || session.username,
            idempotencyKey: `opening_bf_${fab.id}_${bId}`,
            lineIndex: lineIdx++,
            allowUninitializedBalance: true,
          });
          initializedIds.push(balanceId);
          initializedCount += 1;
        }
      }
      const audit = await insertAuditEventSql(
        conn,
        buildImmutableAuditEvent({
          actorId: session.staffId,
          actorName: session.name || session.username,
          actorRole: session.role,
          branchId: session.role === 'super_admin' ? 'all' : session.assignedLocationId,
          action: 'OPENING_STOCK_BACKFILLED',
          targetEntity: 'stock_balances',
          targetId: initializedIds[0] || 'none',
          newValue: { initializedCount, skippedCount },
          reason: `Backfilled ${initializedCount} missing opening stock balances`,
        })
      );
      return {
        docId: initializedIds[0] || 'none',
        extra: { initializedCount, skippedCount, initializedIds: initializedIds.slice(0, 50), auditEventId: audit.id },
      };
    });
  });

  // POST /api/erp/fabrics/delete — Authoritative branch-scoped fabric deletion
  app.post('/api/erp/fabrics/delete', apiRateLimiter, async (req, res) => {
    const fabricId = String(req.body?.fabricId || req.body?.id || '').trim();
    const branchId = String(req.body?.branchId || '').trim();
    if (!isSafeMasterDocId(fabricId)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'Valid fabricId is required.' });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    if (provider === 'firestore') {
      await runFirestoreErpTx(req, res, undefined, branchId, async ({ db: fsDb, session }) => {
        if (!MASTER_FABRIC_ROLES.includes(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot delete fabric catalog records.`, 403);
        }
        const fabRef = fsDb.collection('fabrics').doc(fabricId);
        return fsDb.runTransaction(async (tx) => {
          const snap = await tx.get(fabRef);
          if (!snap.exists) {
            throw new RedTeamSecurityError('NOT_FOUND', `Fabric "${fabricId}" not found.`, 404);
          }
          const existing = snap.data() || {};
          const liveBranch = String(existing.locationId || branchId || '').trim();
          if (liveBranch && !userHasBranchAccess(session, liveBranch)) {
            throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cannot delete fabric "${fabricId}" in branch "${liveBranch}".`, 403);
          }
          tx.delete(fabRef);
          const audit = buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: liveBranch || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
            action: 'FABRIC_DELETED',
            targetEntity: 'fabrics',
            targetId: fabricId,
            previousValue: { id: fabricId, name: existing.name || '', code: existing.code || '' },
            reason: String(req.body?.reason || 'Catalog fabric deleted'),
          });
          tx.set(fsDb.collection('auditEvents').doc(audit.id), audit);
          return { status: 'applied' as const, resultDocId: fabricId, extra: { deleted: true, auditEventId: audit.id } };
        });
      });
      return;
    }

    const key = String(req.body?.idempotencyKey || `fab_del_${fabricId}_${Date.now()}`);
    await runMySqlErpTx(req, res, undefined, branchId, key, 'fabric_delete', async (conn, session) => {
      if (!MASTER_FABRIC_ROLES.includes(session.role)) {
        throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot delete fabric catalog records.`, 403);
      }
      const [rows]: any = await conn.query('SELECT * FROM `fabrics` WHERE id = ? LIMIT 1 FOR UPDATE', [fabricId]);
      const existing = rows?.[0];
      if (!existing) {
        throw new RedTeamSecurityError('NOT_FOUND', `Fabric "${fabricId}" not found.`, 404);
      }
      const liveBranch = String(existing.locationId || branchId || '').trim();
      if (liveBranch && !userHasBranchAccess(session, liveBranch)) {
        throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cannot delete fabric "${fabricId}" in branch "${liveBranch}".`, 403);
      }
      await conn.query('DELETE FROM `fabrics` WHERE id = ?', [fabricId]);
      const audit = await insertAuditEventSql(
        conn,
        buildImmutableAuditEvent({
          actorId: session.staffId,
          actorName: session.name || session.username,
          actorRole: session.role,
          branchId: liveBranch || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
          action: 'FABRIC_DELETED',
          targetEntity: 'fabrics',
          targetId: fabricId,
          previousValue: { id: fabricId, name: existing.name || '', code: existing.code || '' },
          reason: String(req.body?.reason || 'Catalog fabric deleted'),
        })
      );
      return { docId: fabricId, extra: { deleted: true, auditEventId: audit.id } };
    });
  });

  // POST /api/erp/customers/save — Authoritative customer create or profile update (never overwrites AR balances on update)
  const CUSTOMER_SAVE_ROLES = ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'wholesale_manager'];
  app.post('/api/erp/customers/save', apiRateLimiter, async (req, res) => {
    const raw = req.body?.customer;
    if (!raw || typeof raw !== 'object' || !isSafeMasterDocId(raw.id)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'customer object with valid id is required.' });
    }
    if (!raw.name || typeof raw.name !== 'string' || !raw.name.trim()) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'Customer name is required.' });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    const requestedBranch = String(req.body?.branchId || raw.locationId || '').trim();

    const prepareCustomer = (existing: Record<string, any> | null, session: ErpSessionUser) => {
      if (!CUSTOMER_SAVE_ROLES.includes(session.role)) {
        throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot create or update customers.`, 403);
      }
      const isUpdate = Boolean(existing);
      const liveBranch = String(existing?.locationId || raw.locationId || requestedBranch || '').trim();
      if (liveBranch && !userHasBranchAccess(session, liveBranch)) {
        throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cannot modify customer "${raw.id}" in branch "${liveBranch}".`, 403);
      }
      const clean = sanitizePlainForDb(raw);
      // Never allow mass-assignment of identity/RBAC/approval fields
      delete clean.role;
      delete clean.approvedById;
      delete clean.approvedByName;
      delete clean.createdBy;
      delete clean.approvalStatus;
      if (!rolePermitsAction(session.role, 'credit_limit_change')) {
        delete clean.isBlocked;
        delete clean.creditApproved;
        delete clean.creditStatus;
        delete clean.accountStatus;
      }
      if (isUpdate) {
        for (const fk of PROTECTED_CUSTOMER_FIN_KEYS) {
          delete clean[fk];
        }
        if (existing?.locationId) clean.locationId = existing.locationId;
        if (!['super_admin', 'branch_admin', 'store_manager'].includes(session.role)) {
          delete clean.status;
        } else if (clean.status !== undefined && !['active', 'inactive', 'blocked'].includes(String(clean.status))) {
          throw new RedTeamSecurityError('INVALID_CUSTOMER_STATUS', `Invalid customer status "${String(clean.status)}".`, 400);
        }
        return { payload: clean, isUpdate: true, liveBranch };
      }
      // On create: financial balances always start at 0; only credit_limit_change roles may set initial creditLimit > 0
      clean.outstandingBalance = 0;
      clean.totalPurchases = 0;
      clean.totalPaid = 0;
      clean.storeCreditBalance = 0;
      clean.loyaltyPoints = 0;
      const reqLimit = Number(clean.creditLimit || 0);
      clean.creditLimit = rolePermitsAction(session.role, 'credit_limit_change') && Number.isFinite(reqLimit) && reqLimit >= 0 ? reqLimit : 0;
      if (!clean.locationId && session.role !== 'super_admin' && session.assignedLocationId) {
        clean.locationId = session.assignedLocationId;
      }
      return { payload: clean, isUpdate: false, liveBranch: String(clean.locationId || liveBranch || '') };
    };

    if (provider === 'firestore') {
      await runFirestoreErpTx(req, res, undefined, requestedBranch, async ({ db: fsDb, session }) => {
        const custRef = fsDb.collection('customers').doc(String(raw.id));
        const accRef = fsDb.collection('customerCreditAccounts').doc(String(raw.id));
        return fsDb.runTransaction(async (tx) => {
          const [custSnap, accSnap] = await Promise.all([tx.get(custRef), tx.get(accRef)]);
          const existing = custSnap.exists ? (custSnap.data() || {}) : null;
          const { payload, isUpdate, liveBranch } = prepareCustomer(existing, session);
          tx.set(custRef, payload, { merge: isUpdate });
          if (!isUpdate && !accSnap.exists) {
            tx.set(accRef, {
              customerId: String(raw.id),
              customerName: String(payload.name),
              customerPhone: String(payload.phone || ''),
              locationId: payload.locationId || '',
              creditLimit: Number(payload.creditLimit || 0),
              creditPeriodDays: Number(raw.creditPeriodDays || 30),
              totalCreditSales: 0,
              totalPaymentsReceived: 0,
              outstandingBalance: 0,
              isBlocked: false,
            });
          } else if (isUpdate && accSnap.exists) {
            tx.set(accRef, {
              customerName: String(payload.name),
              customerPhone: String(payload.phone ?? accSnap.data()?.customerPhone ?? ''),
            }, { merge: true });
          }
          const audit = buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: liveBranch || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
            action: isUpdate ? 'CUSTOMER_UPDATED' : 'CUSTOMER_CREATED',
            targetEntity: 'customers',
            targetId: String(raw.id),
            newValue: { id: raw.id, name: payload.name, phone: payload.phone || '' },
            reason: isUpdate ? 'Customer profile updated' : 'Customer created',
          });
          tx.set(fsDb.collection('auditEvents').doc(audit.id), audit);
          return { status: 'applied' as const, resultDocId: String(raw.id), extra: { customer: payload, created: !isUpdate, auditEventId: audit.id } };
        });
      });
      return;
    }

    const key = String(req.body?.idempotencyKey || `cust_save_${raw.id}_${Date.now()}`);
    await runMySqlErpTx(req, res, undefined, requestedBranch, key, 'customer_save', async (conn, session) => {
      const [rows]: any = await conn.query('SELECT * FROM `customers` WHERE id = ? LIMIT 1 FOR UPDATE', [String(raw.id)]);
      const existing = rows?.[0] || null;
      const { payload, isUpdate, liveBranch } = prepareCustomer(existing, session);
      const custCols = await getTableCols(conn, 'customers');
      await upsertMysqlFiltered(conn, 'customers', custCols, payload, isUpdate, 'id');
      if (!isUpdate) {
        const accCols = await getTableCols(conn, 'customer_credit_accounts');
        const [accRows]: any = await conn.query('SELECT customerId FROM `customer_credit_accounts` WHERE customerId = ? LIMIT 1', [String(raw.id)]);
        if (!accRows?.[0]) {
          await upsertMysqlFiltered(conn, 'customer_credit_accounts', accCols, {
            customerId: String(raw.id),
            customerName: String(payload.name),
            customerPhone: String(payload.phone || ''),
            creditLimit: Number(payload.creditLimit || 0),
            creditPeriodDays: Number(raw.creditPeriodDays || 30),
            totalCreditSales: 0,
            totalPaymentsReceived: 0,
            outstandingBalance: 0,
            isBlocked: 0,
          }, false, 'customerId');
        }
      }
      const audit = await insertAuditEventSql(
        conn,
        buildImmutableAuditEvent({
          actorId: session.staffId,
          actorName: session.name || session.username,
          actorRole: session.role,
          branchId: liveBranch || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
          action: isUpdate ? 'CUSTOMER_UPDATED' : 'CUSTOMER_CREATED',
          targetEntity: 'customers',
          targetId: String(raw.id),
          newValue: { id: raw.id, name: payload.name, phone: payload.phone || '' },
          reason: isUpdate ? 'Customer profile updated' : 'Customer created',
        })
      );
      return { docId: String(raw.id), extra: { customer: payload, created: !isUpdate, auditEventId: audit.id } };
    });
  });

  // POST /api/erp/customers/delete — Zero-balance guarded authoritative customer delete
  const CUSTOMER_DELETE_ROLES = ['super_admin', 'branch_admin', 'store_manager', 'accountant'];
  app.post('/api/erp/customers/delete', apiRateLimiter, async (req, res) => {
    const customerId = String(req.body?.customerId || req.body?.id || '').trim();
    const branchId = String(req.body?.branchId || '').trim();
    if (!isSafeMasterDocId(customerId)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'Valid customerId is required.' });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    if (provider === 'firestore') {
      await runFirestoreErpTx(req, res, undefined, branchId, async ({ db: fsDb, session }) => {
        if (!CUSTOMER_DELETE_ROLES.includes(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot delete customers.`, 403);
        }
        const custRef = fsDb.collection('customers').doc(customerId);
        const accRef = fsDb.collection('customerCreditAccounts').doc(customerId);
        return fsDb.runTransaction(async (tx) => {
          const [custSnap, accSnap] = await Promise.all([tx.get(custRef), tx.get(accRef)]);
          if (!custSnap.exists) {
            throw new RedTeamSecurityError('NOT_FOUND', `Customer "${customerId}" not found.`, 404);
          }
          const existing = custSnap.data() || {};
          const liveBranch = String(existing.locationId || branchId || '').trim();
          if (liveBranch && !userHasBranchAccess(session, liveBranch)) {
            throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cannot delete customer "${customerId}" in branch "${liveBranch}".`, 403);
          }
          const balance = Math.max(
            Math.abs(Number(existing.outstandingBalance || 0)),
            Math.abs(Number(accSnap.exists ? accSnap.data()?.outstandingBalance || 0 : 0))
          );
          if (balance > 0.01) {
            throw new RedTeamSecurityError('NON_ZERO_BALANCE', `Cannot delete customer "${customerId}" with non-zero outstanding balance (${balance.toFixed(2)}).`, 409);
          }
          tx.delete(custRef);
          if (accSnap.exists) tx.delete(accRef);
          const audit = buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: liveBranch || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
            action: 'CUSTOMER_DELETED',
            targetEntity: 'customers',
            targetId: customerId,
            previousValue: { id: customerId, name: existing.name || '' },
            reason: String(req.body?.reason || 'Customer deleted'),
          });
          tx.set(fsDb.collection('auditEvents').doc(audit.id), audit);
          return { status: 'applied' as const, resultDocId: customerId, extra: { deleted: true, auditEventId: audit.id } };
        });
      });
      return;
    }

    const key = String(req.body?.idempotencyKey || `cust_del_${customerId}_${Date.now()}`);
    await runMySqlErpTx(req, res, undefined, branchId, key, 'customer_delete', async (conn, session) => {
      if (!CUSTOMER_DELETE_ROLES.includes(session.role)) {
        throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot delete customers.`, 403);
      }
      const [rows]: any = await conn.query('SELECT * FROM `customers` WHERE id = ? LIMIT 1 FOR UPDATE', [customerId]);
      const existing = rows?.[0];
      if (!existing) {
        throw new RedTeamSecurityError('NOT_FOUND', `Customer "${customerId}" not found.`, 404);
      }
      const [accRows]: any = await conn.query('SELECT * FROM `customer_credit_accounts` WHERE customerId = ? LIMIT 1 FOR UPDATE', [customerId]);
      const balance = Math.max(
        Math.abs(Number(existing.outstandingBalance || 0)),
        Math.abs(Number(accRows?.[0]?.outstandingBalance || 0))
      );
      if (balance > 0.01) {
        throw new RedTeamSecurityError('NON_ZERO_BALANCE', `Cannot delete customer "${customerId}" with non-zero outstanding balance (${balance.toFixed(2)}).`, 409);
      }
      await conn.query('DELETE FROM `customer_credit_accounts` WHERE customerId = ?', [customerId]);
      await conn.query('DELETE FROM `customers` WHERE id = ?', [customerId]);
      const audit = await insertAuditEventSql(
        conn,
        buildImmutableAuditEvent({
          actorId: session.staffId,
          actorName: session.name || session.username,
          actorRole: session.role,
          branchId: branchId || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
          action: 'CUSTOMER_DELETED',
          targetEntity: 'customers',
          targetId: customerId,
          previousValue: { id: customerId, name: existing.name || '' },
          reason: String(req.body?.reason || 'Customer deleted'),
        })
      );
      return { docId: customerId, extra: { deleted: true, auditEventId: audit.id } };
    });
  });

  // POST /api/erp/credit/limit — Authoritative customer credit limit & period update
  app.post('/api/erp/credit/limit', apiRateLimiter, async (req, res) => {
    const customerId = String(req.body?.customerId || '').trim();
    const creditLimit = Number(req.body?.creditLimit);
    const creditPeriodDays = req.body?.creditPeriodDays !== undefined ? Number(req.body.creditPeriodDays) : undefined;
    const isBlocked = req.body?.isBlocked !== undefined ? Boolean(req.body.isBlocked) : undefined;
    const branchId = String(req.body?.branchId || '').trim();
    const reason = String(req.body?.reason || 'Credit limit updated').trim();
    if (!isSafeMasterDocId(customerId)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'Valid customerId is required.' });
    }
    if (!Number.isFinite(creditLimit) || creditLimit < 0) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'creditLimit must be a non-negative finite number.' });
    }
    if (creditPeriodDays !== undefined && (!Number.isFinite(creditPeriodDays) || creditPeriodDays < 0 || creditPeriodDays > 3650)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'creditPeriodDays must be between 0 and 3650.' });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    if (provider === 'firestore') {
      await runFirestoreErpTx(req, res, 'credit_limit_change', branchId, async ({ db: fsDb, session, overrideToken }) => {
        const overrideClaims = overrideToken ? verifyErpToken(overrideToken, signingSecret) as any : undefined;
        if (!rolePermitsAction(session.role, 'credit_limit_change') && !overrideClaims) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot change customer credit limits.`, 403);
        }
        const custRef = fsDb.collection('customers').doc(customerId);
        const accRef = fsDb.collection('customerCreditAccounts').doc(customerId);
        return fsDb.runTransaction(async (tx) => {
          const [custSnap, accSnap] = await Promise.all([tx.get(custRef), tx.get(accRef)]);
          if (!custSnap.exists && !accSnap.exists) {
            throw new RedTeamSecurityError('NOT_FOUND', `Customer "${customerId}" not found.`, 404);
          }
          const custData = custSnap.exists ? (custSnap.data() || {}) : {};
          const accData = accSnap.exists ? (accSnap.data() || {}) : {};
          const liveBranch = String(custData.locationId || accData.locationId || branchId || '').trim();
          if (liveBranch && !userHasBranchAccess(session, liveBranch)) {
            throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cannot change credit limit for customer "${customerId}" in branch "${liveBranch}".`, 403);
          }
          const prevLimit = Number(accData.creditLimit ?? custData.creditLimit ?? 0);
          const accPatch: Record<string, any> = {
            customerId,
            customerName: String(accData.customerName || custData.name || customerId),
            customerPhone: String(accData.customerPhone || custData.phone || ''),
            creditLimit,
            ...(creditPeriodDays !== undefined ? { creditPeriodDays: Math.round(creditPeriodDays) } : {}),
            ...(isBlocked !== undefined ? { isBlocked } : {}),
          };
          if (!accSnap.exists) {
            accPatch.totalCreditSales = 0;
            accPatch.totalPaymentsReceived = 0;
            accPatch.outstandingBalance = Number(custData.outstandingBalance || 0);
          }
          tx.set(accRef, accPatch, { merge: true });
          if (custSnap.exists) {
            tx.set(custRef, { creditLimit }, { merge: true });
          }
          const audit = buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: liveBranch || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
            action: 'CREDIT_LIMIT_UPDATED',
            targetEntity: 'customerCreditAccounts',
            targetId: customerId,
            previousValue: { creditLimit: prevLimit },
            newValue: { creditLimit, ...(creditPeriodDays !== undefined ? { creditPeriodDays: Math.round(creditPeriodDays) } : {}) },
            reason,
            approvedById: overrideClaims?.approverId,
            approvedByName: overrideClaims?.approverName,
          });
          tx.set(fsDb.collection('auditEvents').doc(audit.id), audit);
          return { status: 'applied' as const, resultDocId: customerId, extra: { previousLimit: prevLimit, creditLimit, auditEventId: audit.id } };
        });
      });
      return;
    }

    const key = String(req.body?.idempotencyKey || `credit_lim_${customerId}_${Date.now()}`);
    await runMySqlErpTx(req, res, 'credit_limit_change', branchId, key, 'credit_limit_update', async (conn, session, overrideClaims) => {
      if (!rolePermitsAction(session.role, 'credit_limit_change') && !overrideClaims) {
        throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot change customer credit limits.`, 403);
      }
      const [custRows]: any = await conn.query('SELECT * FROM `customers` WHERE id = ? LIMIT 1 FOR UPDATE', [customerId]);
      const [accRows]: any = await conn.query('SELECT * FROM `customer_credit_accounts` WHERE customerId = ? LIMIT 1 FOR UPDATE', [customerId]);
      if (!custRows?.[0] && !accRows?.[0]) {
        throw new RedTeamSecurityError('NOT_FOUND', `Customer "${customerId}" not found.`, 404);
      }
      const prevLimit = Number(accRows?.[0]?.creditLimit ?? custRows?.[0]?.creditLimit ?? 0);
      if (custRows?.[0]) {
        await conn.query('UPDATE `customers` SET creditLimit = ? WHERE id = ?', [creditLimit, customerId]);
      }
      if (accRows?.[0]) {
        const sets = ['creditLimit = ?'];
        const vals: any[] = [creditLimit];
        if (creditPeriodDays !== undefined) { sets.push('creditPeriodDays = ?'); vals.push(Math.round(creditPeriodDays)); }
        if (isBlocked !== undefined) { sets.push('isBlocked = ?'); vals.push(isBlocked ? 1 : 0); }
        vals.push(customerId);
        await conn.query(`UPDATE \`customer_credit_accounts\` SET ${sets.join(', ')} WHERE customerId = ?`, vals);
      } else if (custRows?.[0]) {
        await conn.query(
          'INSERT INTO `customer_credit_accounts` (customerId, customerName, customerPhone, creditLimit, creditPeriodDays, totalCreditSales, totalPaymentsReceived, outstandingBalance, isBlocked) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)',
          [customerId, String(custRows[0].name || customerId), String(custRows[0].phone || ''), creditLimit, Math.round(creditPeriodDays ?? 30), Number(custRows[0].outstandingBalance || 0), isBlocked ? 1 : 0]
        );
      }
      const audit = await insertAuditEventSql(
        conn,
        buildImmutableAuditEvent({
          actorId: session.staffId,
          actorName: session.name || session.username,
          actorRole: session.role,
          branchId: branchId || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
          action: 'CREDIT_LIMIT_UPDATED',
          targetEntity: 'customer_credit_accounts',
          targetId: customerId,
          previousValue: { creditLimit: prevLimit },
          newValue: { creditLimit, ...(creditPeriodDays !== undefined ? { creditPeriodDays: Math.round(creditPeriodDays) } : {}) },
          reason,
          approvedById: overrideClaims?.approverId,
          approvedByName: overrideClaims?.approverName,
        })
      );
      return { docId: customerId, extra: { previousLimit: prevLimit, creditLimit, auditEventId: audit.id } };
    });
  });

  // POST /api/erp/suppliers/save — Authoritative supplier create or profile update (AP balances strictly immutable here)
  const SUPPLIER_SAVE_ROLES = ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'accountant'];
  app.post('/api/erp/suppliers/save', apiRateLimiter, async (req, res) => {
    const raw = req.body?.supplier;
    if (!raw || typeof raw !== 'object' || !isSafeMasterDocId(raw.id)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'supplier object with valid id is required.' });
    }
    if (!raw.name || typeof raw.name !== 'string' || !raw.name.trim()) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'Supplier name is required.' });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    const requestedBranch = String(req.body?.branchId || raw.locationId || '').trim();

    const prepareSupplier = (existing: Record<string, any> | null, session: ErpSessionUser) => {
      if (!SUPPLIER_SAVE_ROLES.includes(session.role)) {
        throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot create or edit suppliers.`, 403);
      }
      const isUpdate = Boolean(existing);
      const liveBranch = String(existing?.locationId || raw.locationId || requestedBranch || '').trim();
      if (liveBranch && !userHasBranchAccess(session, liveBranch)) {
        throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cannot modify supplier "${raw.id}" in branch "${liveBranch}".`, 403);
      }
      const clean = sanitizePlainForDb(raw);
      delete clean.role;
      delete clean.approvedById;
      delete clean.approvedByName;
      delete clean.createdBy;
      delete clean.approvalStatus;
      if (clean.status !== undefined && !['active', 'inactive', 'blocked'].includes(String(clean.status))) {
        throw new RedTeamSecurityError('INVALID_SUPPLIER_STATUS', `Invalid supplier status "${String(clean.status)}".`, 400);
      }
      if (isUpdate) {
        for (const fk of PROTECTED_SUPPLIER_FIN_KEYS) {
          delete clean[fk];
        }
        if (existing?.locationId) clean.locationId = existing.locationId;
        if (!['super_admin', 'branch_admin', 'store_manager'].includes(session.role)) {
          delete clean.status;
        }
        return { payload: clean, isUpdate: true, liveBranch };
      }
      clean.totalPurchases = 0;
      clean.paidAmount = 0;
      clean.outstandingPayable = 0;
      if (!clean.locationId && session.role !== 'super_admin' && session.assignedLocationId) {
        clean.locationId = session.assignedLocationId;
      }
      return { payload: clean, isUpdate: false, liveBranch: String(clean.locationId || liveBranch || '') };
    };

    if (provider === 'firestore') {
      await runFirestoreErpTx(req, res, undefined, requestedBranch, async ({ db: fsDb, session }) => {
        const supRef = fsDb.collection('suppliers').doc(String(raw.id));
        return fsDb.runTransaction(async (tx) => {
          const snap = await tx.get(supRef);
          const existing = snap.exists ? (snap.data() || {}) : null;
          const { payload, isUpdate, liveBranch } = prepareSupplier(existing, session);
          tx.set(supRef, payload, { merge: isUpdate });
          const audit = buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: liveBranch || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
            action: isUpdate ? 'SUPPLIER_UPDATED' : 'SUPPLIER_CREATED',
            targetEntity: 'suppliers',
            targetId: String(raw.id),
            newValue: { id: raw.id, name: payload.name },
            reason: isUpdate ? 'Supplier profile updated' : 'Supplier created',
          });
          tx.set(fsDb.collection('auditEvents').doc(audit.id), audit);
          return { status: 'applied' as const, resultDocId: String(raw.id), extra: { supplier: payload, created: !isUpdate, auditEventId: audit.id } };
        });
      });
      return;
    }

    const key = String(req.body?.idempotencyKey || `sup_save_${raw.id}_${Date.now()}`);
    await runMySqlErpTx(req, res, undefined, requestedBranch, key, 'supplier_save', async (conn, session) => {
      const [rows]: any = await conn.query('SELECT * FROM `suppliers` WHERE id = ? LIMIT 1 FOR UPDATE', [String(raw.id)]);
      const existing = rows?.[0] || null;
      const { payload, isUpdate, liveBranch } = prepareSupplier(existing, session);
      const colSet = await getTableCols(conn, 'suppliers');
      await upsertMysqlFiltered(conn, 'suppliers', colSet, payload, isUpdate, 'id');
      const audit = await insertAuditEventSql(
        conn,
        buildImmutableAuditEvent({
          actorId: session.staffId,
          actorName: session.name || session.username,
          actorRole: session.role,
          branchId: liveBranch || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
          action: isUpdate ? 'SUPPLIER_UPDATED' : 'SUPPLIER_CREATED',
          targetEntity: 'suppliers',
          targetId: String(raw.id),
          newValue: { id: raw.id, name: payload.name },
          reason: isUpdate ? 'Supplier profile updated' : 'Supplier created',
        })
      );
      return { docId: String(raw.id), extra: { supplier: payload, created: !isUpdate, auditEventId: audit.id } };
    });
  });

  // POST /api/erp/suppliers/delete — Authoritative supplier delete (with optional server-side fabric unlink cascade)
  const SUPPLIER_DELETE_ROLES = ['super_admin', 'branch_admin', 'store_manager', 'accountant'];
  app.post('/api/erp/suppliers/delete', apiRateLimiter, async (req, res) => {
    const supplierId = String(req.body?.supplierId || req.body?.id || '').trim();
    const cascade = Boolean(req.body?.cascade);
    const branchId = String(req.body?.branchId || '').trim();
    if (!isSafeMasterDocId(supplierId)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'Valid supplierId is required.' });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    if (provider === 'firestore') {
      await runFirestoreErpTx(req, res, undefined, branchId, async ({ db: fsDb, session }) => {
        if (!SUPPLIER_DELETE_ROLES.includes(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot delete suppliers.`, 403);
        }
        const supRef = fsDb.collection('suppliers').doc(supplierId);
        const linkedFabrics = cascade
          ? await queryFirestoreFiltered(fsDb, 'fabrics', [{ field: 'supplierId', op: '==', value: supplierId }])
          : [];
        return fsDb.runTransaction(async (tx) => {
          const snap = await tx.get(supRef);
          if (!snap.exists) {
            throw new RedTeamSecurityError('NOT_FOUND', `Supplier "${supplierId}" not found.`, 404);
          }
          const existing = snap.data() || {};
          const liveBranch = String(existing.locationId || branchId || '').trim();
          if (liveBranch && !userHasBranchAccess(session, liveBranch)) {
            throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cannot delete supplier "${supplierId}" in branch "${liveBranch}".`, 403);
          }
          if (!cascade && Math.abs(Number(existing.outstandingPayable || 0)) > 0.01) {
            throw new RedTeamSecurityError('NON_ZERO_PAYABLE', `Cannot delete supplier "${supplierId}" with outstanding payable (${existing.outstandingPayable}).`, 409);
          }
          let unlinkedCount = 0;
          if (cascade) {
            for (const fab of linkedFabrics) {
              if (!fab?.id) continue;
              tx.set(fsDb.collection('fabrics').doc(String(fab.id)), { supplierId: '', supplier: '', supplierName: '' }, { merge: true });
              unlinkedCount += 1;
            }
          }
          tx.delete(supRef);
          const audit = buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName: session.name || session.username,
            actorRole: session.role,
            branchId: liveBranch || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
            action: cascade ? 'SUPPLIER_CASCADE_DELETED' : 'SUPPLIER_DELETED',
            targetEntity: 'suppliers',
            targetId: supplierId,
            previousValue: { id: supplierId, name: existing.name || '' },
            newValue: { unlinkedFabrics: unlinkedCount },
            reason: String(req.body?.reason || 'Supplier deleted'),
          });
          tx.set(fsDb.collection('auditEvents').doc(audit.id), audit);
          return { status: 'applied' as const, resultDocId: supplierId, extra: { deleted: true, unlinkedFabrics: unlinkedCount, auditEventId: audit.id } };
        });
      });
      return;
    }

    const key = String(req.body?.idempotencyKey || `sup_del_${supplierId}_${Date.now()}`);
    await runMySqlErpTx(req, res, undefined, branchId, key, 'supplier_delete', async (conn, session) => {
      if (!SUPPLIER_DELETE_ROLES.includes(session.role)) {
        throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot delete suppliers.`, 403);
      }
      const [rows]: any = await conn.query('SELECT * FROM `suppliers` WHERE id = ? LIMIT 1 FOR UPDATE', [supplierId]);
      const existing = rows?.[0];
      if (!existing) {
        throw new RedTeamSecurityError('NOT_FOUND', `Supplier "${supplierId}" not found.`, 404);
      }
      const liveBranch = String(existing.locationId || branchId || '').trim();
      if (liveBranch && !userHasBranchAccess(session, liveBranch)) {
        throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cannot delete supplier "${supplierId}" in branch "${liveBranch}".`, 403);
      }
      if (!cascade && Math.abs(Number(existing.outstandingPayable || 0)) > 0.01) {
        throw new RedTeamSecurityError('NON_ZERO_PAYABLE', `Cannot delete supplier "${supplierId}" with outstanding payable (${existing.outstandingPayable}).`, 409);
      }
      await conn.query('DELETE FROM `suppliers` WHERE id = ?', [supplierId]);
      const audit = await insertAuditEventSql(
        conn,
        buildImmutableAuditEvent({
          actorId: session.staffId,
          actorName: session.name || session.username,
          actorRole: session.role,
          branchId: liveBranch || (session.role === 'super_admin' ? 'all' : session.assignedLocationId),
          action: cascade ? 'SUPPLIER_CASCADE_DELETED' : 'SUPPLIER_DELETED',
          targetEntity: 'suppliers',
          targetId: supplierId,
          previousValue: { id: supplierId, name: existing.name || '' },
          reason: String(req.body?.reason || 'Supplier deleted'),
        })
      );
      return { docId: supplierId, extra: { deleted: true, auditEventId: audit.id } };
    });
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
            'SELECT status, inTransitDispatched, sourceLocationId FROM `stock_transfer_notes` WHERE id = ? LIMIT 1 FOR UPDATE',
            [transferId]
          );
          const existingStn = stnRows?.[0];
          if (existingStn) {
            if (existingStn.sourceLocationId && String(existingStn.sourceLocationId) !== String(fromBranchId)) {
              throw new RedTeamSecurityError(
                'TRANSFER_ORIGIN_MISMATCH',
                `Spoofed origin branch "${fromBranchId}" does not match authoritative transfer origin "${existingStn.sourceLocationId}".`,
                403
              );
            }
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
            'SELECT status, items, sourceLocationId, destinationLocationId, inTransitDispatched FROM `stock_transfer_notes` WHERE id = ? LIMIT 1 FOR UPDATE',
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
            if (
              String(row.status || '') === 'pending' &&
              !(row.inTransitDispatched === 1 || row.inTransitDispatched === true)
            ) {
              throw new RedTeamSecurityError(
                'TRANSFER_NOT_DISPATCHED',
                `Transfer ${stnNumber} has not been dispatched yet and cannot be received.`,
                409
              );
            }
            if (row.sourceLocationId) {
              resolvedFromBranch = String(row.sourceLocationId);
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
          id: transferId,
          stnNumber,
          fromLocationId: resolvedFromBranch || fromBranchId,
          toLocationId: toBranchId,
          status: 'confirmed_received',
          receivedDate: now,
          receiptConfirmedAt: now,
          items: existingStnItems,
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
            'completed',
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
        // Never trust client-supplied invoice status or paidAmount — derive strictly on server
        const finalInvStatus = finalMatchStatus === 'variance_hold' ? 'draft' : 'posted';

        const invDate = String(rawInv.invoiceDate || rawInv.date || new Date().toISOString().slice(0, 10));
        const finalInvoice: any = {
          id: invId,
          invoiceNumber: invNum,
          supplierBillNumber: String(rawInv.supplierBillNumber || invNum),
          supplierId: String(rawInv.supplierId || poDoc?.supplierId || grnDoc?.supplierId || ''),
          supplierName: String(rawInv.supplierName || poDoc?.supplierName || grnDoc?.supplierName || 'Supplier'),
          locationId: String(rawInv.locationId || ''),
          purchaseOrderId: rawInv.purchaseOrderId || undefined,
          poNumber: rawInv.poNumber || poDoc?.poNumber || undefined,
          grnId: rawInv.grnId || undefined,
          grnNumber: rawInv.grnNumber || grnDoc?.grnNumber || undefined,
          invoiceDate: invDate,
          date: invDate,
          dueDate: String(rawInv.dueDate || invDate),
          notes: typeof rawInv.notes === 'string' ? rawInv.notes : undefined,
          lines: Array.isArray(rawInv.lines) ? rawInv.lines : [],
          subtotal: verifiedTotals.subtotal,
          taxTotal: verifiedTotals.taxTotal,
          grandTotal: verifiedTotals.grandTotal,
          threeWayMatchStatus: finalMatchStatus,
          matchVarianceAmount: matchRes.varianceAmount,
          matchNotes: matchRes.issues.join(' | '),
          status: finalInvStatus,
          paidAmount: 0,
          balanceDue: verifiedTotals.grandTotal,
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

        const linkedSupTxId = String(txRecord?.id || resolvedPayId);
        await insertSupplierTransactionStrictSql(conn, {
          id: linkedSupTxId,
          supplierId: String(supplierId),
          supplierName: authoritativeSupplierName,
          locationId: String(locationId),
          type: String(txRecord?.type || 'payment_made'),
          amount: payAmt,
          paymentMethod: paymentMethod || 'bank_transfer',
          referenceNumber,
          notes: txRecord?.notes ? String(txRecord.notes) : undefined,
          itemsSummary: txRecord?.itemsSummary ? String(txRecord.itemsSummary) : undefined,
          lineItems: txRecord?.lineItems,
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
          await upsertUniqueChequeSql(conn, {
            ...buildServerVerifiedChequeRecord({
              rawCheque: chequeRecord,
              authoritativeAmount: payAmt,
              locationId: String(locationId),
              partyId: String(supplierId),
              partyName: authoritativeSupplierName,
              expectedType: 'issued',
            }),
            partyType: 'supplier',
            issueDate: String(chequeRecord.issueDate || payDate),
            dueDate: String(chequeRecord.dueDate || payDate),
            bankAccountId: bankAccountId ? String(bankAccountId) : chequeRecord.bankAccountId || null,
            relatedInvoiceOrPo: referenceNumber || chequeRecord.relatedInvoiceOrPo || null,
            accountingState: 'deducted_on_issue',
            partyAccountDeltaApplied: payAmt,
            linkedSupplierTxId: linkedSupTxId,
            notes: txRecord?.notes || chequeRecord.notes || null,
            updatedAt: new Date().toISOString(),
          });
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

  // Shared helpers for complete, race-free, idempotent destructive clear endpoints (SEC V17)
  const CLEAR_BATCH_SIZE = 200;
  const CLEAR_MAX_PASSES = 250; // up to 50,000 docs per clear request; throws CLEAR_INCOMPLETE instead of truncating

  const validateDestructiveIdempotencyKey = (raw: any): string | null => {
    const key = String(raw || '').trim();
    if (!key || key.length < 6 || key.length > 128) return null;
    if (!/^[A-Za-z0-9_.:-]+$/.test(key)) return null;
    return key;
  };

  async function queryFirestoreNextBatch(
    fsDb: FirestoreAdminLike,
    collectionName: string,
    filters: Array<{ field: string; op: string; value: any }>,
    batchSize: number,
    cursorDoc?: any
  ): Promise<{ docs: Array<Record<string, any>>; rawLastDoc: any; hasMore: boolean }> {
    let ref: any = fsDb.collection(collectionName);
    let pushedAll = true;
    for (const f of filters) {
      if (typeof ref.where === 'function') {
        const nextRef = ref.where(f.field, f.op, f.value);
        if (nextRef && typeof nextRef.get === 'function') {
          ref = nextRef;
          continue;
        }
      }
      pushedAll = false;
    }
    const supportsCursor =
      pushedAll &&
      typeof ref.orderBy === 'function' &&
      typeof ref.startAfter === 'function' &&
      typeof ref.limit === 'function';
    if (supportsCursor) {
      let q = ref.orderBy('__name__');
      if (cursorDoc) q = q.startAfter(cursorDoc);
      q = q.limit(batchSize);
      const snap = await q.get();
      const rawDocs = Array.isArray(snap?.docs) ? snap.docs : [];
      return {
        docs: rawDocs.map((d: any) => ({ id: d.id, ...(d.data() || {}) })),
        rawLastDoc: rawDocs.length > 0 ? rawDocs[rawDocs.length - 1] : null,
        hasMore: rawDocs.length === batchSize,
      };
    }
    const snap = await ref.get();
    const rawDocs = Array.isArray(snap?.docs) ? snap.docs : [];
    const mapped = rawDocs.map((d: any) => ({ id: d.id, ...(d.data() || {}) }));
    // Apply client-side filter safety net when backend harness doesn't push all predicates
    const filtered = filters.reduce((acc, f) => {
      if (f.op === '==') return acc.filter((item) => item[f.field] === f.value);
      return acc;
    }, mapped);
    return {
      docs: filtered,
      rawLastDoc: null,
      hasMore: false,
    };
  }

  async function hasRemainingAuthorizedFirestoreDoc(params: {
    fsDb: FirestoreAdminLike;
    session: ErpSessionUser;
    collectionName: string;
    filters: Array<{ field: string; op: string; value: any }>;
    predicate?: (doc: Record<string, any>) => boolean;
  }): Promise<boolean> {
    const { fsDb, session, collectionName, filters, predicate } = params;
    let cursorDoc: any = null;
    for (let page = 0; page < CLEAR_MAX_PASSES; page += 1) {
      const batch = await queryFirestoreNextBatch(fsDb, collectionName, filters, CLEAR_BATCH_SIZE, cursorDoc);
      const found = batch.docs.some((d) => {
        if (!d?.id) return false;
        const docBranch = String(d.locationId || '');
        if (docBranch && !userHasBranchAccess(session, docBranch)) return false;
        if (predicate && !predicate(d)) return false;
        return true;
      });
      if (found) return true;
      if (!batch.hasMore || !batch.rawLastDoc) return false;
      cursorDoc = batch.rawLastDoc;
    }
    throw new RedTeamSecurityError(
      'CLEAR_INCOMPLETE',
      `Verification scan exceeded maximum batch passes (${CLEAR_MAX_PASSES}) on "${collectionName}".`,
      503
    );
  }

  async function drainFirestoreAuthorizedCollection(params: {
    fsDb: FirestoreAdminLike;
    session: ErpSessionUser;
    collectionName: string;
    filters: Array<{ field: string; op: string; value: any }>;
    predicate?: (doc: Record<string, any>) => boolean;
    deletedIds: Set<string>;
  }): Promise<{ passes: number }> {
    const { fsDb, session, collectionName, filters, predicate, deletedIds } = params;
    let passes = 0;
    let cursorDoc: any = null;
    while (passes < CLEAR_MAX_PASSES) {
      passes += 1;
      const batch = await queryFirestoreNextBatch(fsDb, collectionName, filters, CLEAR_BATCH_SIZE, cursorDoc);
      const targets = batch.docs.filter((d) => {
        if (!d?.id) return false;
        const docBranch = String(d.locationId || '');
        if (docBranch && !userHasBranchAccess(session, docBranch)) return false;
        if (predicate && !predicate(d)) return false;
        return true;
      });
      if (targets.length === 0) {
        if (!batch.hasMore || !batch.rawLastDoc) return { passes };
        // Advance cursor past unauthorized pages so we never stop early
        cursorDoc = batch.rawLastDoc;
        continue;
      }
      // Reset cursor after deleting so subsequent passes catch any docs raced in at earlier IDs
      cursorDoc = null;
      // Delete in chunks <= CLEAR_BATCH_SIZE inside atomic transactions, re-checking doc existence
      for (let i = 0; i < targets.length; i += CLEAR_BATCH_SIZE) {
        const chunk = targets.slice(i, i + CLEAR_BATCH_SIZE);
        await fsDb.runTransaction(async (tx) => {
          const refs = chunk.map((d) => fsDb.collection(collectionName).doc(String(d.id)));
          const snaps = await Promise.all(refs.map((r) => tx.get(r)));
          for (let j = 0; j < chunk.length; j += 1) {
            if (!snaps[j].exists) continue;
            const live = snaps[j].data() || {};
            const liveBranch = String(live.locationId || '');
            if (liveBranch && !userHasBranchAccess(session, liveBranch)) continue;
            if (predicate && !predicate({ id: chunk[j].id, ...live })) continue;
            tx.delete(refs[j]);
            deletedIds.add(String(chunk[j].id));
          }
        });
      }
    }
    if (passes >= CLEAR_MAX_PASSES) {
      throw new RedTeamSecurityError(
        'CLEAR_INCOMPLETE',
        `Clear operation exceeded maximum batch passes (${CLEAR_MAX_PASSES}) on "${collectionName}". Retry with the same idempotencyKey to finish draining.`,
        503
      );
    }
    return { passes };
  }

  async function resetFirestoreAuthorizedCollection(params: {
    fsDb: FirestoreAdminLike;
    session: ErpSessionUser;
    collectionName: string;
    filters: Array<{ field: string; op: string; value: any }>;
    resetPatch: Record<string, any>;
    resetIds: Set<string>;
  }): Promise<void> {
    const { fsDb, session, collectionName, filters, resetPatch, resetIds } = params;
    let cursorDoc: any = null;
    for (let page = 0; page < CLEAR_MAX_PASSES; page += 1) {
      const res = await queryFirestoreNextBatch(fsDb, collectionName, filters, CLEAR_BATCH_SIZE, cursorDoc);
      const targets = res.docs.filter((d) => {
        if (!d?.id) return false;
        const docBranch = String(d.locationId || '');
        if (docBranch && !userHasBranchAccess(session, docBranch)) return false;
        return true;
      });
      for (let i = 0; i < targets.length; i += CLEAR_BATCH_SIZE) {
        const chunk = targets.slice(i, i + CLEAR_BATCH_SIZE);
        await fsDb.runTransaction(async (tx) => {
          const refs = chunk.map((d) => fsDb.collection(collectionName).doc(String(d.id)));
          const snaps = await Promise.all(refs.map((r) => tx.get(r)));
          for (let j = 0; j < chunk.length; j += 1) {
            if (!snaps[j].exists) continue;
            const live = snaps[j].data() || {};
            const liveBranch = String(live.locationId || '');
            if (liveBranch && !userHasBranchAccess(session, liveBranch)) continue;
            tx.set(refs[j], resetPatch, { merge: true });
            resetIds.add(String(chunk[j].id));
          }
        });
      }
      if (!res.hasMore || !res.rawLastDoc) break;
      cursorDoc = res.rawLastDoc;
    }
  }

  // POST /api/erp/cash/clear — Server-authoritative, paginated, race-free, idempotent cash register clear
  const CASH_CLEAR_ROLES = ['super_admin', 'branch_admin', 'store_manager'];
  app.post('/api/erp/cash/clear', apiRateLimiter, async (req, res) => {
    const requestedBranch = String(req.body?.branchId || '').trim();
    const idempotencyKey = validateDestructiveIdempotencyKey(req.body?.idempotencyKey);
    if (!idempotencyKey) {
      return res.status(400).json({
        success: false,
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        error: 'Explicit idempotencyKey (6-128 safe characters) is required for destructive clear operations.',
      });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    if (provider === 'firestore') {
      await runFirestoreErpTx(req, res, undefined, requestedBranch, async ({ db: fsDb, session }) => {
        if (!CASH_CLEAR_ROLES.includes(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot clear cash transactions.`, 403);
        }
        const effectiveBranch =
          session.role === 'super_admin' && (!requestedBranch || requestedBranch === 'all')
            ? 'all'
            : requestedBranch || session.assignedLocationId;
        if (effectiveBranch !== 'all' && !userHasBranchAccess(session, effectiveBranch)) {
          throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cannot clear cash register for branch "${effectiveBranch}".`, 403);
        }
        const requestHash = computeCanonicalPayloadHash({ op: 'cash_clear', branchId: effectiveBranch });
        const cleanIdemp = idempotencyKey.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 128);
        const idempRef = fsDb.collection('syncIdempotencyKeys').doc(cleanIdemp);
        const lockRef = fsDb.collection('branchClearLocks').doc(`cash_${effectiveBranch}`);

        // Phase 1: Atomically claim idempotency lock
        const claim = await fsDb.runTransaction(async (tx) => {
          const idempSnap = await tx.get(idempRef);
          if (idempSnap.exists) {
            const existing = idempSnap.data() || {};
            if (existing.requestHash && existing.requestHash !== requestHash) {
              throw new RedTeamSecurityError(
                'IDEMPOTENCY_PAYLOAD_MISMATCH',
                'This idempotencyKey was already used for a different branch or destructive operation.',
                409
              );
            }
            if (existing.status === 'applied' || existing.status === 'duplicate_ignored') {
              return { alreadyDone: true as const, cached: existing };
            }
            if (existing.status === 'in_progress') {
              throw new RedTeamSecurityError(
                'OPERATION_IN_PROGRESS',
                'This clear operation is currently executing. Retry shortly with the same idempotencyKey.',
                409
              );
            }
          }
          tx.set(idempRef, {
            id: cleanIdemp,
            idempotencyKey: cleanIdemp,
            operationType: 'cash_clear',
            status: 'in_progress',
            requestHash,
            branchId: effectiveBranch,
            actorId: session.staffId,
            startedAt: new Date().toISOString(),
          });
          return { alreadyDone: false as const, cached: null };
        });

        if (claim.alreadyDone && claim.cached) {
          return {
            status: 'duplicate_ignored' as const,
            resultDocId: effectiveBranch,
            extra: {
              duplicate: true,
              deletedCount: Number(claim.cached.deletedCount || 0),
              zeroedShifts: Number(claim.cached.zeroedShifts || 0),
              clearPassCount: Number(claim.cached.clearPassCount || 0),
              auditEventId: claim.cached.auditEventId,
            },
          };
        }

        const filters =
          effectiveBranch === 'all' ? [] : [{ field: 'locationId', op: '==', value: effectiveBranch }];
        const deletedIds = new Set<string>();
        const zeroedShiftIds = new Set<string>();
        let totalPasses = 0;

        try {
          // Phase 2: Repeat-until-empty paginated drain + fenced finalization
          let finalized = false;
          for (let fenceRound = 0; fenceRound < 5; fenceRound += 1) {
            const drain = await drainFirestoreAuthorizedCollection({
              fsDb,
              session,
              collectionName: 'cashTransactions',
              filters,
              deletedIds,
            });
            totalPasses += drain.passes;

            await resetFirestoreAuthorizedCollection({
              fsDb,
              session,
              collectionName: 'posShifts',
              filters,
              resetPatch: {
                openingFloat: 0,
                cashSales: 0,
                cashRefunds: 0,
                cashExpenses: 0,
                expectedCashAtClose: 0,
                nonSaleCashIn: 0,
              },
              resetIds: zeroedShiftIds,
            });

            // Confirmation check: ensure zero newly raced-in authorized docs remain before sealing audit + idempotency
            const hasRemaining = await hasRemainingAuthorizedFirestoreDoc({
              fsDb,
              session,
              collectionName: 'cashTransactions',
              filters,
            });
            if (hasRemaining) continue;

            // Fenced commit: advance branch clearGeneration, write SINGLE audit event, mark idempotency applied
            await fsDb.runTransaction(async (tx) => {
              const lockSnap = await tx.get(lockRef);
              const nextGen = Number(lockSnap.exists ? lockSnap.data()?.clearGeneration || 0 : 0) + 1;
              tx.set(lockRef, {
                branchId: effectiveBranch,
                clearGeneration: nextGen,
                lastClearedAt: new Date().toISOString(),
                lastClearIdempotencyKey: cleanIdemp,
              });
              const audit = buildImmutableAuditEvent({
                actorId: session.staffId,
                actorName: session.name || session.username,
                actorRole: session.role,
                branchId: effectiveBranch,
                action: 'CASH_LEDGER_CLEARED',
                targetEntity: 'cashTransactions',
                targetId: effectiveBranch,
                newValue: {
                  deletedCount: deletedIds.size,
                  zeroedShifts: zeroedShiftIds.size,
                  clearPassCount: totalPasses,
                  clearGeneration: nextGen,
                },
                reason: String(req.body?.reason || 'Server-authoritative cash register clear'),
                referenceTxId: cleanIdemp,
              });
              tx.set(fsDb.collection('auditEvents').doc(audit.id), audit);
              tx.set(idempRef, {
                id: cleanIdemp,
                idempotencyKey: cleanIdemp,
                operationType: 'cash_clear',
                status: 'applied',
                requestHash,
                branchId: effectiveBranch,
                resultDocId: effectiveBranch,
                deletedCount: deletedIds.size,
                zeroedShifts: zeroedShiftIds.size,
                clearPassCount: totalPasses,
                clearGeneration: nextGen,
                auditEventId: audit.id,
                processedAt: new Date().toISOString(),
              });
            });
            finalized = true;
            break;
          }
          if (!finalized) {
            throw new RedTeamSecurityError(
              'CLEAR_CONCURRENCY_RETRY',
              'Concurrent cash transactions prevented finalization. Retry with the same idempotencyKey.',
              503
            );
          }
        } catch (err) {
          // Mark idempotency failed so caller can safely retry with the SAME key to finish draining
          try {
            await fsDb.runTransaction(async (tx) => {
              const s = await tx.get(idempRef);
              if (s.exists && s.data()?.status === 'in_progress') {
                tx.set(idempRef, { status: 'failed', lastErrorAt: new Date().toISOString() }, { merge: true });
              }
            });
          } catch {}
          throw err;
        }

        const finalSnap = await idempRef.get();
        const finalData = finalSnap.data() || {};
        return {
          status: 'applied' as const,
          resultDocId: effectiveBranch,
          extra: {
            deletedCount: deletedIds.size,
            zeroedShifts: zeroedShiftIds.size,
            clearPassCount: totalPasses,
            clearGeneration: Number(finalData.clearGeneration || 1),
            auditEventId: finalData.auditEventId,
          },
        };
      });
      return;
    }

    await runMySqlErpTx(req, res, undefined, requestedBranch, idempotencyKey, 'cash_clear', async (conn, session) => {
      if (!CASH_CLEAR_ROLES.includes(session.role)) {
        throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot clear cash transactions.`, 403);
      }
      const effectiveBranch =
        session.role === 'super_admin' && (!requestedBranch || requestedBranch === 'all')
          ? 'all'
          : requestedBranch || session.assignedLocationId;
      if (effectiveBranch !== 'all' && !userHasBranchAccess(session, effectiveBranch)) {
        throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cannot clear cash register for branch "${effectiveBranch}".`, 403);
      }
      const [existingRows]: any =
        effectiveBranch === 'all'
          ? await conn.query('SELECT id FROM `cash_transactions`')
          : await conn.query('SELECT id FROM `cash_transactions` WHERE locationId = ?', [effectiveBranch]);
      const deletedCount = Array.isArray(existingRows) ? existingRows.length : 0;
      if (effectiveBranch === 'all') {
        await conn.query('DELETE FROM `cash_transactions`');
      } else {
        await conn.query('DELETE FROM `cash_transactions` WHERE locationId = ?', [effectiveBranch]);
      }
      // Parity with Firestore: zero authorized pos_shifts counters if table exists in schema
      let zeroedShifts = 0;
      try {
        const [shiftRows]: any =
          effectiveBranch === 'all'
            ? await conn.query('SELECT id FROM `pos_shifts`')
            : await conn.query('SELECT id FROM `pos_shifts` WHERE locationId = ?', [effectiveBranch]);
        zeroedShifts = Array.isArray(shiftRows) ? shiftRows.length : 0;
        if (zeroedShifts > 0) {
          if (effectiveBranch === 'all') {
            await conn.query(
              'UPDATE `pos_shifts` SET openingFloat = 0, cashSales = 0, cashRefunds = 0, cashExpenses = 0, expectedCashAtClose = 0'
            );
          } else {
            await conn.query(
              'UPDATE `pos_shifts` SET openingFloat = 0, cashSales = 0, cashRefunds = 0, cashExpenses = 0, expectedCashAtClose = 0 WHERE locationId = ?',
              [effectiveBranch]
            );
          }
        }
      } catch (err: any) {
        if (err?.code !== 'ER_NO_SUCH_TABLE' && !/doesn't exist/i.test(String(err?.message || ''))) {
          throw err;
        }
      }
      const audit = await insertAuditEventSql(
        conn,
        buildImmutableAuditEvent({
          actorId: session.staffId,
          actorName: session.name || session.username,
          actorRole: session.role,
          branchId: effectiveBranch,
          action: 'CASH_LEDGER_CLEARED',
          targetEntity: 'cash_transactions',
          targetId: effectiveBranch,
          newValue: { deletedCount, zeroedShifts, clearPassCount: 1 },
          reason: String(req.body?.reason || 'Server-authoritative cash register clear'),
          referenceTxId: idempotencyKey,
        })
      );
      return { docId: effectiveBranch, extra: { deletedCount, zeroedShifts, clearPassCount: 1, auditEventId: audit.id } };
    });
  });

  // POST /api/erp/suppliers/clear-transactions — Server-authoritative, paginated, race-free, idempotent supplier ledger clear
  const SUPPLIER_CLEAR_ROLES = ['super_admin', 'branch_admin', 'store_manager', 'accountant'];
  app.post('/api/erp/suppliers/clear-transactions', apiRateLimiter, async (req, res) => {
    const requestedBranch = String(req.body?.branchId || '').trim();
    const idempotencyKey = validateDestructiveIdempotencyKey(req.body?.idempotencyKey);
    if (!idempotencyKey) {
      return res.status(400).json({
        success: false,
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        error: 'Explicit idempotencyKey (6-128 safe characters) is required for destructive clear operations.',
      });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    if (provider === 'firestore') {
      await runFirestoreErpTx(req, res, undefined, requestedBranch, async ({ db: fsDb, session }) => {
        if (!SUPPLIER_CLEAR_ROLES.includes(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot clear supplier transactions.`, 403);
        }
        const effectiveBranch =
          session.role === 'super_admin' && (!requestedBranch || requestedBranch === 'all')
            ? 'all'
            : requestedBranch || session.assignedLocationId;
        if (effectiveBranch !== 'all' && !userHasBranchAccess(session, effectiveBranch)) {
          throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cannot clear supplier ledger for branch "${effectiveBranch}".`, 403);
        }
        const requestHash = computeCanonicalPayloadHash({ op: 'supplier_clear', branchId: effectiveBranch });
        const cleanIdemp = idempotencyKey.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 128);
        const idempRef = fsDb.collection('syncIdempotencyKeys').doc(cleanIdemp);
        const lockRef = fsDb.collection('branchClearLocks').doc(`supplier_${effectiveBranch}`);

        const claim = await fsDb.runTransaction(async (tx) => {
          const idempSnap = await tx.get(idempRef);
          if (idempSnap.exists) {
            const existing = idempSnap.data() || {};
            if (existing.requestHash && existing.requestHash !== requestHash) {
              throw new RedTeamSecurityError(
                'IDEMPOTENCY_PAYLOAD_MISMATCH',
                'This idempotencyKey was already used for a different branch or destructive operation.',
                409
              );
            }
            if (existing.status === 'applied' || existing.status === 'duplicate_ignored') {
              return { alreadyDone: true as const, cached: existing };
            }
            if (existing.status === 'in_progress') {
              throw new RedTeamSecurityError(
                'OPERATION_IN_PROGRESS',
                'This clear operation is currently executing. Retry shortly with the same idempotencyKey.',
                409
              );
            }
          }
          tx.set(idempRef, {
            id: cleanIdemp,
            idempotencyKey: cleanIdemp,
            operationType: 'supplier_clear',
            status: 'in_progress',
            requestHash,
            branchId: effectiveBranch,
            actorId: session.staffId,
            startedAt: new Date().toISOString(),
          });
          return { alreadyDone: false as const, cached: null };
        });

        if (claim.alreadyDone && claim.cached) {
          return {
            status: 'duplicate_ignored' as const,
            resultDocId: effectiveBranch,
            extra: {
              duplicate: true,
              deletedStxCount: Number(claim.cached.deletedStxCount || 0),
              deletedCashCount: Number(claim.cached.deletedCashCount || 0),
              resetSupplierCount: Number(claim.cached.resetSupplierCount || 0),
              clearPassCount: Number(claim.cached.clearPassCount || 0),
              auditEventId: claim.cached.auditEventId,
            },
          };
        }

        const branchFilters =
          effectiveBranch === 'all' ? [] : [{ field: 'locationId', op: '==', value: effectiveBranch }];
        const cashSupFilters =
          effectiveBranch === 'all'
            ? [{ field: 'category', op: '==', value: 'supplier_payment' }]
            : [
                { field: 'category', op: '==', value: 'supplier_payment' },
                { field: 'locationId', op: '==', value: effectiveBranch },
              ];
        const deletedStxIds = new Set<string>();
        const deletedCashIds = new Set<string>();
        const resetSupplierIds = new Set<string>();
        let totalPasses = 0;

        try {
          let finalized = false;
          for (let fenceRound = 0; fenceRound < 5; fenceRound += 1) {
            const stxDrain = await drainFirestoreAuthorizedCollection({
              fsDb,
              session,
              collectionName: 'supplierTransactions',
              filters: branchFilters,
              deletedIds: deletedStxIds,
            });
            const cashDrain = await drainFirestoreAuthorizedCollection({
              fsDb,
              session,
              collectionName: 'cashTransactions',
              filters: cashSupFilters,
              predicate: (d) =>
                d.category === 'supplier_payment' &&
                (effectiveBranch === 'all' || !d.locationId || d.locationId === effectiveBranch),
              deletedIds: deletedCashIds,
            });
            totalPasses += stxDrain.passes + cashDrain.passes;

            await resetFirestoreAuthorizedCollection({
              fsDb,
              session,
              collectionName: 'suppliers',
              filters: branchFilters,
              resetPatch: { totalPurchases: 0, paidAmount: 0, outstandingPayable: 0 },
              resetIds: resetSupplierIds,
            });

            const hasRemainingStx = await hasRemainingAuthorizedFirestoreDoc({
              fsDb,
              session,
              collectionName: 'supplierTransactions',
              filters: branchFilters,
            });
            const hasRemainingCash = await hasRemainingAuthorizedFirestoreDoc({
              fsDb,
              session,
              collectionName: 'cashTransactions',
              filters: cashSupFilters,
              predicate: (d) =>
                d.category === 'supplier_payment' &&
                (effectiveBranch === 'all' || !d.locationId || d.locationId === effectiveBranch),
            });
            if (hasRemainingStx || hasRemainingCash) continue;

            await fsDb.runTransaction(async (tx) => {
              const lockSnap = await tx.get(lockRef);
              const nextGen = Number(lockSnap.exists ? lockSnap.data()?.clearGeneration || 0 : 0) + 1;
              tx.set(lockRef, {
                branchId: effectiveBranch,
                clearGeneration: nextGen,
                lastClearedAt: new Date().toISOString(),
                lastClearIdempotencyKey: cleanIdemp,
              });
              const audit = buildImmutableAuditEvent({
                actorId: session.staffId,
                actorName: session.name || session.username,
                actorRole: session.role,
                branchId: effectiveBranch,
                action: 'SUPPLIER_LEDGER_CLEARED',
                targetEntity: 'supplierTransactions',
                targetId: effectiveBranch,
                newValue: {
                  deletedStxCount: deletedStxIds.size,
                  deletedCashCount: deletedCashIds.size,
                  resetSupplierCount: resetSupplierIds.size,
                  clearPassCount: totalPasses,
                  clearGeneration: nextGen,
                },
                reason: String(req.body?.reason || 'Server-authoritative supplier ledger clear'),
                referenceTxId: cleanIdemp,
              });
              tx.set(fsDb.collection('auditEvents').doc(audit.id), audit);
              tx.set(idempRef, {
                id: cleanIdemp,
                idempotencyKey: cleanIdemp,
                operationType: 'supplier_clear',
                status: 'applied',
                requestHash,
                branchId: effectiveBranch,
                resultDocId: effectiveBranch,
                deletedStxCount: deletedStxIds.size,
                deletedCashCount: deletedCashIds.size,
                resetSupplierCount: resetSupplierIds.size,
                clearPassCount: totalPasses,
                clearGeneration: nextGen,
                auditEventId: audit.id,
                processedAt: new Date().toISOString(),
              });
            });
            finalized = true;
            break;
          }
          if (!finalized) {
            throw new RedTeamSecurityError(
              'CLEAR_CONCURRENCY_RETRY',
              'Concurrent supplier transactions prevented finalization. Retry with the same idempotencyKey.',
              503
            );
          }
        } catch (err) {
          try {
            await fsDb.runTransaction(async (tx) => {
              const s = await tx.get(idempRef);
              if (s.exists && s.data()?.status === 'in_progress') {
                tx.set(idempRef, { status: 'failed', lastErrorAt: new Date().toISOString() }, { merge: true });
              }
            });
          } catch {}
          throw err;
        }

        const finalSnap = await idempRef.get();
        const finalData = finalSnap.data() || {};
        return {
          status: 'applied' as const,
          resultDocId: effectiveBranch,
          extra: {
            deletedStxCount: deletedStxIds.size,
            deletedCashCount: deletedCashIds.size,
            resetSupplierCount: resetSupplierIds.size,
            clearPassCount: totalPasses,
            clearGeneration: Number(finalData.clearGeneration || 1),
            auditEventId: finalData.auditEventId,
          },
        };
      });
      return;
    }

    await runMySqlErpTx(req, res, undefined, requestedBranch, idempotencyKey, 'supplier_clear', async (conn, session) => {
      if (!SUPPLIER_CLEAR_ROLES.includes(session.role)) {
        throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot clear supplier transactions.`, 403);
      }
      const effectiveBranch =
        session.role === 'super_admin' && (!requestedBranch || requestedBranch === 'all')
          ? 'all'
          : requestedBranch || session.assignedLocationId;
      if (effectiveBranch !== 'all' && !userHasBranchAccess(session, effectiveBranch)) {
        throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cannot clear supplier ledger for branch "${effectiveBranch}".`, 403);
      }
      const [stxRows]: any =
        effectiveBranch === 'all'
          ? await conn.query('SELECT id FROM `supplier_transactions`')
          : await conn.query('SELECT id FROM `supplier_transactions` WHERE locationId = ?', [effectiveBranch]);
      const deletedStxCount = Array.isArray(stxRows) ? stxRows.length : 0;

      // Parity with Firestore: delete linked supplier_payment cash transactions
      let deletedCashCount = 0;
      try {
        const [cashRows]: any =
          effectiveBranch === 'all'
            ? await conn.query('SELECT id FROM `cash_transactions` WHERE category = ?', ['supplier_payment'])
            : await conn.query('SELECT id FROM `cash_transactions` WHERE category = ? AND locationId = ?', ['supplier_payment', effectiveBranch]);
        deletedCashCount = Array.isArray(cashRows) ? cashRows.length : 0;
        if (deletedCashCount > 0) {
          if (effectiveBranch === 'all') {
            await conn.query('DELETE FROM `cash_transactions` WHERE category = ?', ['supplier_payment']);
          } else {
            await conn.query('DELETE FROM `cash_transactions` WHERE category = ? AND locationId = ?', ['supplier_payment', effectiveBranch]);
          }
        }
      } catch (err: any) {
        if (err?.code !== 'ER_BAD_FIELD_ERROR' && err?.code !== 'ER_NO_SUCH_TABLE') throw err;
      }

      const [supRows]: any =
        effectiveBranch === 'all'
          ? await conn.query('SELECT id FROM `suppliers`')
          : await conn.query('SELECT id FROM `suppliers` WHERE locationId = ?', [effectiveBranch]);
      const resetSupplierCount = Array.isArray(supRows) ? supRows.length : 0;

      if (effectiveBranch === 'all') {
        await conn.query('DELETE FROM `supplier_transactions`');
        await conn.query('UPDATE `suppliers` SET totalPurchases = 0, paidAmount = 0, outstandingPayable = 0');
      } else {
        await conn.query('DELETE FROM `supplier_transactions` WHERE locationId = ?', [effectiveBranch]);
        await conn.query(
          'UPDATE `suppliers` SET totalPurchases = 0, paidAmount = 0, outstandingPayable = 0 WHERE locationId = ?',
          [effectiveBranch]
        );
      }
      const audit = await insertAuditEventSql(
        conn,
        buildImmutableAuditEvent({
          actorId: session.staffId,
          actorName: session.name || session.username,
          actorRole: session.role,
          branchId: effectiveBranch,
          action: 'SUPPLIER_LEDGER_CLEARED',
          targetEntity: 'supplier_transactions',
          targetId: effectiveBranch,
          newValue: { deletedStxCount, deletedCashCount, resetSupplierCount, clearPassCount: 1 },
          reason: String(req.body?.reason || 'Server-authoritative supplier ledger clear'),
          referenceTxId: idempotencyKey,
        })
      );
      return {
        docId: effectiveBranch,
        extra: { deletedStxCount, deletedCashCount, resetSupplierCount, clearPassCount: 1, auditEventId: audit.id },
      };
    });
  });

  // POST /api/erp/cheques/status
  app.post('/api/erp/cheques/status', apiRateLimiter, async (req, res) => {
    const { cheque, chequeId: rawChequeId, newStatus, bankAccountId, updatedCheque: rawUpdatedCheque, idempotencyKey } = req.body || {};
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
        const allowedChequeStatuses = new Set([
          'pending', 'deposited', 'presented', 'cleared', 'bounced',
          'on_hold', 'returned', 'replaced', 'cancelled', 'endorsed',
        ]);
        if (typeof newStatus !== 'string' || !allowedChequeStatuses.has(newStatus)) {
          throw new RedTeamSecurityError('INVALID_CHEQUE_STATUS', `Unsupported cheque status "${String(newStatus)}".`, 400);
        }

        const [chqRows]: any = await conn.query(
          'SELECT * FROM `cheques` WHERE id = ? LIMIT 1 FOR UPDATE',
          [resolvedChequeId]
        );
        const liveChqRaw = chqRows?.[0];
        if (!liveChqRaw) {
          throw new RedTeamSecurityError(
            'CHEQUE_NOT_FOUND',
            `Cheque "${resolvedChequeId}" does not exist in the authoritative database.`,
            404
          );
        }
        const liveChq = parseRowJsonFields(liveChqRaw);
        if (liveChq.locationId && !userHasBranchAccess(session, String(liveChq.locationId))) {
          throw new RedTeamSecurityError(
            'BRANCH_SCOPE_DENIED',
            `Cheque "${liveChq.id}" belongs to branch "${liveChq.locationId}".`,
            403
          );
        }
        const currentStatus = String(liveChq.status || 'pending');
        if (
          currentStatus === 'cleared' ||
          currentStatus === 'bounced' ||
          currentStatus === 'cancelled' ||
          currentStatus === 'returned' ||
          currentStatus === 'replaced'
        ) {
          throw new Error(
            `ALREADY_FINALIZED: Cheque #${liveChq.chequeNumber} is already finalized as "${currentStatus}".`
          );
        }
        const allowedNext: Record<string, Set<string>> = {
          pending: new Set(['deposited', 'presented', 'cleared', 'bounced', 'cancelled', 'on_hold', 'returned', 'replaced', 'endorsed']),
          deposited: new Set(['cleared', 'bounced', 'on_hold', 'returned', 'replaced']),
          presented: new Set(['cleared', 'bounced', 'on_hold', 'returned', 'replaced']),
          on_hold: new Set(['pending', 'deposited', 'presented', 'cleared', 'bounced', 'cancelled', 'returned', 'replaced', 'endorsed']),
          endorsed: new Set(['pending', 'cleared', 'bounced', 'returned', 'replaced']),
        };
        const permittedSet = allowedNext[currentStatus];
        if (!permittedSet || !permittedSet.has(newStatus)) {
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
        const isThirdPartyEndorsed = Boolean(liveChq.isThirdPartyEndorsed);
        const chqLocationId = String(liveChq.locationId || '');
        const chqPartyId = liveChq.partyId ? String(liveChq.partyId) : '';
        const chqPartyName = String(liveChq.partyName || (isIssued ? 'Supplier' : 'Customer'));
        const chqNumber = String(liveChq.chequeNumber || liveChq.id);
        const resolvedPartyType = String(liveChq.partyType || (isIssued ? 'supplier' : 'customer'));
        const endorsedToSupplierId = liveChq.endorsedToSupplierId ? String(liveChq.endorsedToSupplierId) : '';
        const endorsedToSupplierName = String(liveChq.endorsedToSupplierName || 'Supplier');
        const todayStr = new Date().toISOString().slice(0, 10);
        const nowTimeStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
        const actorName = session.name || session.username || 'Staff';
        const noteText = String(rawUpdatedCheque?.bounceReason || rawUpdatedCheque?.notes || req.body?.notes || '').trim();

        const currentPartyApplied = roundMoney(
          liveChq.partyAccountDeltaApplied !== undefined && liveChq.partyAccountDeltaApplied !== null
            ? Number(liveChq.partyAccountDeltaApplied)
            : liveChq.accountingState === 'deducted_on_issue' || liveChq.accountingState === 'pos_paid_direct'
            ? amt
            : 0
        );
        const currentEndorsedApplied = roundMoney(
          liveChq.endorsedSupplierDeltaApplied !== undefined && liveChq.endorsedSupplierDeltaApplied !== null
            ? Number(liveChq.endorsedSupplierDeltaApplied)
            : liveChq.endorsedAccountingState === 'deducted_on_issue'
            ? amt
            : 0
        );
        const currentBankApplied = roundMoney(Number(liveChq.bankBalanceApplied || 0));

        const requestedBankId = String(bankAccountId || '').trim();
        const effectiveClearBankId = isThirdPartyEndorsed
          ? ''
          : requestedBankId || String(liveChq.bankAccountId || '').trim();

        // 1. Validate & reconcile bank balance BEFORE mutating cheque status (fail-closed 404/403)
        let nextBankApplied = currentBankApplied;
        if (newStatus === 'cleared' && amt > 0) {
          if (isThirdPartyEndorsed) {
            if (currentBankApplied !== 0 && liveChq.bankAccountId) {
              await updateBankBalanceScopedSql(conn, {
                bankAccountId: String(liveChq.bankAccountId),
                branchId: chqLocationId,
                deltaAmount: roundMoney(-currentBankApplied),
              });
            }
            nextBankApplied = 0;
          } else if (effectiveClearBankId) {
            const targetBankDelta = isIssued ? -amt : amt;
            if (liveChq.bankAccountId && String(liveChq.bankAccountId) !== effectiveClearBankId && currentBankApplied !== 0) {
              await updateBankBalanceScopedSql(conn, {
                bankAccountId: String(liveChq.bankAccountId),
                branchId: chqLocationId,
                deltaAmount: roundMoney(-currentBankApplied),
              });
              await updateBankBalanceScopedSql(conn, {
                bankAccountId: effectiveClearBankId,
                branchId: chqLocationId,
                deltaAmount: targetBankDelta,
              });
            } else {
              const neededBankDelta = roundMoney(targetBankDelta - currentBankApplied);
              if (neededBankDelta !== 0) {
                await updateBankBalanceScopedSql(conn, {
                  bankAccountId: effectiveClearBankId,
                  branchId: chqLocationId,
                  deltaAmount: neededBankDelta,
                });
              }
            }
            nextBankApplied = targetBankDelta;
          }
        } else if (
          (newStatus === 'bounced' || newStatus === 'cancelled' || newStatus === 'returned' || newStatus === 'replaced') &&
          currentBankApplied !== 0
        ) {
          const revBankId = String(liveChq.bankAccountId || effectiveClearBankId || '').trim();
          if (revBankId) {
            await updateBankBalanceScopedSql(conn, {
              bankAccountId: revBankId,
              branchId: chqLocationId,
              deltaAmount: roundMoney(-currentBankApplied),
            });
          }
          nextBankApplied = 0;
        }

        // 2. Post balanced GL Journal Entries ONLY on cleared / bounced (pending -> cancelled keeps 0 GL)
        if ((newStatus === 'cleared' || newStatus === 'bounced') && amt > 0) {
          const je = await insertJournalAndLinesSql(conn, {
            postingDate: todayStr,
            locationId: chqLocationId,
            sourceModule: newStatus === 'cleared' ? 'cheque_clear' : 'cheque_bounce',
            sourceDocumentId: liveChq.id,
            sourceReference: chqNumber,
            description: `Cheque ${chqNumber} ${newStatus}`,
            idempotencyKey: `je_chq_${liveChq.id}_${newStatus}`,
            createdBy: actorName,
            lines:
              newStatus === 'cleared'
                ? isThirdPartyEndorsed
                  ? [
                      {
                        controlType: 'ap',
                        debit: amt,
                        locationId: chqLocationId,
                        partyType: 'supplier',
                        partyId: endorsedToSupplierId || chqPartyId,
                        memo: `3rd-party endorsed cheque cleared ${chqNumber}`,
                      },
                      {
                        controlType: 'cheque_clearing',
                        credit: amt,
                        locationId: chqLocationId,
                        memo: `3rd-party endorsed cheque cleared ${chqNumber}`,
                      },
                    ]
                  : isIssued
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

        // 3. Reconcile Primary Party (Customer AR / Supplier AP) + Endorsed 3rd-Party Supplier + Subledgers
        let nextPartyApplied = currentPartyApplied;
        let nextAccountingState = String(liveChq.accountingState || 'none');
        let nextEndorsedApplied = currentEndorsedApplied;
        let nextEndorsedState = liveChq.endorsedAccountingState ? String(liveChq.endorsedAccountingState) : undefined;

        const updateCustomerAndCreditAccount = async (params: {
          customerId: string;
          balanceDelta: number;
          paymentReceivedDelta: number;
          creditSalesDelta: number;
          txType: 'payment_received' | 'adjustment';
          txAmount: number;
          txDescription: string;
          paymentDateForMeta?: string;
        }) => {
          let nextBal = 0;
          let custName = chqPartyName;
          let custPhone = '';
          let custFound = false;
          try {
            const [custRows]: any = await conn.query(
              'SELECT id, name, phone, creditLimit, outstandingBalance FROM `customers` WHERE id = ? LIMIT 1 FOR UPDATE',
              [params.customerId]
            );
            if (custRows?.[0]) {
              custFound = true;
              custName = String(custRows[0].name || chqPartyName);
              custPhone = String(custRows[0].phone || '');
              const curCustBal = roundMoney(Number(custRows[0].outstandingBalance || 0));
              nextBal = Math.max(0, roundMoney(curCustBal + params.balanceDelta));
              await conn.query(
                'UPDATE `customers` SET `outstandingBalance` = ? WHERE `id` = ?',
                [nextBal, params.customerId]
              );
            }
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
          }
          try {
            const [accRows]: any = await conn.query(
              'SELECT * FROM `customer_credit_accounts` WHERE customerId = ? LIMIT 1 FOR UPDATE',
              [params.customerId]
            );
            if (accRows?.[0]) {
              const liveAcc = accRows[0];
              const curAccBal = roundMoney(Number(liveAcc.outstandingBalance || 0));
              nextBal = Math.max(0, roundMoney(curAccBal + params.balanceDelta));
              const nextPayRec = Math.max(0, roundMoney(Number(liveAcc.totalPaymentsReceived || 0) + params.paymentReceivedDelta));
              const nextCreditSales = Math.max(
                roundMoney(Number(liveAcc.totalCreditSales || 0) + params.creditSalesDelta),
                roundMoney(nextBal + nextPayRec)
              );
              const nextLastPaymentDate = params.paymentDateForMeta || liveAcc.lastPaymentDate || null;
              const nextLastPaymentAmount =
                params.paymentDateForMeta && params.txAmount > 0
                  ? roundMoney(params.txAmount)
                  : liveAcc.lastPaymentAmount ?? null;
              await conn.query(
                'UPDATE `customer_credit_accounts` SET `totalPaymentsReceived` = ?, `totalCreditSales` = ?, `outstandingBalance` = ?, `lastPaymentDate` = ?, `lastPaymentAmount` = ? WHERE `customerId` = ?',
                [
                  nextPayRec,
                  nextCreditSales,
                  nextBal,
                  nextLastPaymentDate,
                  nextLastPaymentAmount,
                  params.customerId,
                ]
              );
            } else if (custFound && (params.balanceDelta !== 0 || params.paymentReceivedDelta !== 0)) {
              const nextPayRec = Math.max(0, roundMoney(params.paymentReceivedDelta));
              const nextCreditSales = Math.max(roundMoney(params.creditSalesDelta), roundMoney(nextBal + nextPayRec));
              await conn.query(
                'INSERT INTO `customer_credit_accounts` (`customerId`, `customerName`, `customerPhone`, `creditLimit`, `creditPeriodDays`, `totalCreditSales`, `totalPaymentsReceived`, `outstandingBalance`, `isBlocked`, `lastPaymentDate`, `lastPaymentAmount`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)',
                [
                  params.customerId,
                  custName,
                  custPhone,
                  15000,
                  30,
                  nextCreditSales,
                  nextPayRec,
                  nextBal,
                  params.paymentDateForMeta || null,
                  params.paymentDateForMeta && params.txAmount > 0 ? roundMoney(params.txAmount) : null,
                ]
              );
            }
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
          }
          await createCustomerCreditTxSql(conn, {
            id: `cctx_${newStatus}_${liveChq.id}_${Date.now()}`,
            customerId: params.customerId,
            locationId: chqLocationId,
            type: params.txType,
            amount: params.txAmount,
            balanceAfter: nextBal,
            invoiceNumber: liveChq.relatedInvoiceOrPo || null,
            receiptNumber: chqNumber,
            paymentMode: 'cheque',
            referenceNumber: chqNumber,
            description: params.txDescription,
            notes: params.txDescription,
            createdBy: actorName,
            handledBy: actorName,
            fromType: params.txType === 'payment_received' ? 'customer' : 'bank_account',
            fromDetails: params.txType === 'payment_received' ? `${custName} (Cheque #${chqNumber})` : `Dishonored Cheque #${chqNumber}`,
            toType: isThirdPartyEndorsed ? 'supplier' : effectiveClearBankId ? 'bank_account' : 'customer',
            toDetails: isThirdPartyEndorsed
              ? `3rd-Party Endorsed -> ${endorsedToSupplierName}`
              : params.txType === 'payment_received'
              ? 'Cleared Cheque Settlement'
              : `${custName} Receivable Restored`,
            bankAccountId: effectiveClearBankId || null,
            date: nowTimeStr,
          });
        };

        if (newStatus === 'cleared' && amt > 0) {
          const neededReduction = roundMoney(amt - currentPartyApplied);
          if (!isIssued && chqPartyId && resolvedPartyType === 'customer') {
            if (neededReduction > 0) {
              await updateCustomerAndCreditAccount({
                customerId: chqPartyId,
                balanceDelta: -neededReduction,
                paymentReceivedDelta: neededReduction,
                creditSalesDelta: 0,
                txType: 'payment_received',
                txAmount: neededReduction,
                txDescription: `Cheque #${chqNumber} PASSED / CLEARED — Deducted ${neededReduction.toFixed(2)} from customer balance`,
                paymentDateForMeta: todayStr,
              });
            }
            nextPartyApplied = amt;
            nextAccountingState =
              liveChq.accountingState === 'pos_paid_direct' || liveChq.accountingState === 'deducted_on_issue'
                ? String(liveChq.accountingState)
                : 'deducted_on_clear';
          } else if (isIssued && chqPartyId && (resolvedPartyType === 'supplier' || resolvedPartyType === 'weaver')) {
            if (neededReduction > 0) {
              let supName = chqPartyName;
              try {
                const [supRows]: any = await conn.query(
                  'SELECT id, name, paidAmount, outstandingPayable FROM `suppliers` WHERE id = ? LIMIT 1 FOR UPDATE',
                  [chqPartyId]
                );
                if (supRows?.[0]) {
                  supName = String(supRows[0].name || chqPartyName);
                  const nextPaid = roundMoney(Number(supRows[0].paidAmount || 0) + neededReduction);
                  const nextPayable = Math.max(0, roundMoney(Number(supRows[0].outstandingPayable || 0) - neededReduction));
                  await conn.query(
                    'UPDATE `suppliers` SET `paidAmount` = ?, `outstandingPayable` = ? WHERE `id` = ?',
                    [nextPaid, nextPayable, chqPartyId]
                  );
                }
              } catch (err: any) {
                if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
              }
              await insertSupplierTransactionStrictSql(conn, {
                id: `stx_clr_${liveChq.id}_${Date.now()}`,
                supplierId: chqPartyId,
                supplierName: supName,
                locationId: chqLocationId,
                type: 'payment_made',
                amount: neededReduction,
                paymentMethod: 'cheque',
                referenceNumber: chqNumber,
                notes: `Issued Cheque #${chqNumber} PASSED / CLEARED — Settled ${neededReduction.toFixed(2)} supplier payable`,
                date: todayStr,
                createdBy: actorName,
              });
            }
            nextPartyApplied = amt;
            nextAccountingState =
              liveChq.accountingState === 'deducted_on_issue' ? 'deducted_on_issue' : 'deducted_on_clear';
          }

          if (isThirdPartyEndorsed && endorsedToSupplierId) {
            const neededEndorsed = roundMoney(amt - currentEndorsedApplied);
            if (neededEndorsed > 0) {
              let endSupName = endorsedToSupplierName;
              try {
                const [endRows]: any = await conn.query(
                  'SELECT id, name, paidAmount, outstandingPayable FROM `suppliers` WHERE id = ? LIMIT 1 FOR UPDATE',
                  [endorsedToSupplierId]
                );
                if (endRows?.[0]) {
                  endSupName = String(endRows[0].name || endorsedToSupplierName);
                  const nextPaid = roundMoney(Number(endRows[0].paidAmount || 0) + neededEndorsed);
                  const nextPayable = Math.max(0, roundMoney(Number(endRows[0].outstandingPayable || 0) - neededEndorsed));
                  await conn.query(
                    'UPDATE `suppliers` SET `paidAmount` = ?, `outstandingPayable` = ? WHERE `id` = ?',
                    [nextPaid, nextPayable, endorsedToSupplierId]
                  );
                }
              } catch (err: any) {
                if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
              }
              await insertSupplierTransactionStrictSql(conn, {
                id: `stx_3pclr_${liveChq.id}_${Date.now()}`,
                supplierId: endorsedToSupplierId,
                supplierName: endSupName,
                locationId: chqLocationId,
                type: 'payment_made',
                amount: neededEndorsed,
                paymentMethod: 'cheque',
                referenceNumber: chqNumber,
                notes: `3rd-Party Customer Cheque #${chqNumber} (From: ${chqPartyName}) PASSED — Settled ${neededEndorsed.toFixed(2)} payable`,
                date: todayStr,
                createdBy: actorName,
              });
            }
            nextEndorsedApplied = amt;
            nextEndorsedState =
              liveChq.endorsedAccountingState === 'deducted_on_issue' ? 'deducted_on_issue' : 'deducted_on_clear';
          }
        } else if (
          (newStatus === 'bounced' || newStatus === 'cancelled' || newStatus === 'returned' || newStatus === 'replaced') &&
          amt > 0
        ) {
          // Wait: if legacy/test cheque had NO accountingState and NO partyAccountDeltaApplied field in DB, preserve exact legacy bounce reversal for un-tracked tests while NEVER double-charging explicit pending_account rows
          const hasExplicitAccountingTracking =
            liveChq.accountingState !== undefined && liveChq.accountingState !== null;
          const revertAmount =
            currentPartyApplied > 0
              ? currentPartyApplied
              : !hasExplicitAccountingTracking && newStatus === 'bounced'
              ? amt
              : 0;

          if (chqPartyId) {
            if (isIssued && (resolvedPartyType === 'supplier' || resolvedPartyType === 'weaver')) {
              if (revertAmount > 0) {
                let supName = chqPartyName;
                try {
                  const [supRows]: any = await conn.query(
                    'SELECT id, name, paidAmount, outstandingPayable FROM `suppliers` WHERE id = ? LIMIT 1 FOR UPDATE',
                    [chqPartyId]
                  );
                  if (supRows?.[0]) {
                    supName = String(supRows[0].name || chqPartyName);
                    const nextPaid = Math.max(0, roundMoney(Number(supRows[0].paidAmount || 0) - revertAmount));
                    const nextPayable = roundMoney(Number(supRows[0].outstandingPayable || 0) + revertAmount);
                    await conn.query(
                      'UPDATE `suppliers` SET `paidAmount` = ?, `outstandingPayable` = ? WHERE `id` = ?',
                      [nextPaid, nextPayable, chqPartyId]
                    );
                  }
                } catch (err: any) {
                  if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
                }
                await insertSupplierTransactionStrictSql(conn, {
                  id: `stx_bnc_${liveChq.id}_${Date.now()}`,
                  supplierId: chqPartyId,
                  supplierName: supName,
                  locationId: chqLocationId,
                  type: 'cheque_bounce_reversal',
                  amount: revertAmount,
                  paymentMethod: 'cheque',
                  referenceNumber: chqNumber,
                  notes: `Issued Cheque #${chqNumber} ${newStatus.toUpperCase()} — Recalculated payable +${revertAmount.toFixed(2)}`,
                  date: todayStr,
                  createdBy: actorName,
                });
              } else if (newStatus === 'bounced') {
                await insertSupplierTransactionStrictSql(conn, {
                  id: `stx_bnc_${liveChq.id}_${Date.now()}`,
                  supplierId: chqPartyId,
                  supplierName: chqPartyName,
                  locationId: chqLocationId,
                  type: 'cheque_bounce_reversal',
                  amount: 0,
                  paymentMethod: 'cheque',
                  referenceNumber: chqNumber,
                  notes: `Issued Cheque #${chqNumber} BOUNCED (${noteText || 'Dishonored'}) — Pending settlement voided`,
                  date: todayStr,
                  createdBy: actorName,
                });
              }
            } else if (!isIssued && resolvedPartyType === 'customer') {
              if (revertAmount > 0) {
                const wasPosDirect = liveChq.accountingState === 'pos_paid_direct';
                await updateCustomerAndCreditAccount({
                  customerId: chqPartyId,
                  balanceDelta: +revertAmount,
                  paymentReceivedDelta: wasPosDirect ? 0 : -revertAmount,
                  creditSalesDelta: wasPosDirect ? revertAmount : 0,
                  txType: 'adjustment',
                  txAmount: revertAmount,
                  txDescription: `Cheque #${chqNumber} ${newStatus.toUpperCase()}${noteText ? ` (${noteText})` : ''} — Recalculated +${revertAmount.toFixed(2)} to customer receivable`,
                });
              } else if (newStatus === 'bounced') {
                await updateCustomerAndCreditAccount({
                  customerId: chqPartyId,
                  balanceDelta: 0,
                  paymentReceivedDelta: 0,
                  creditSalesDelta: 0,
                  txType: 'adjustment',
                  txAmount: 0,
                  txDescription: `Cheque #${chqNumber} BOUNCED (${noteText || 'Dishonored'}) — Pending cheque voided`,
                });
              }
            }
          }

          if (isThirdPartyEndorsed && endorsedToSupplierId) {
            if (currentEndorsedApplied > 0) {
              let endSupName = endorsedToSupplierName;
              try {
                const [endRows]: any = await conn.query(
                  'SELECT id, name, paidAmount, outstandingPayable FROM `suppliers` WHERE id = ? LIMIT 1 FOR UPDATE',
                  [endorsedToSupplierId]
                );
                if (endRows?.[0]) {
                  endSupName = String(endRows[0].name || endorsedToSupplierName);
                  const nextPaid = Math.max(0, roundMoney(Number(endRows[0].paidAmount || 0) - currentEndorsedApplied));
                  const nextPayable = roundMoney(Number(endRows[0].outstandingPayable || 0) + currentEndorsedApplied);
                  await conn.query(
                    'UPDATE `suppliers` SET `paidAmount` = ?, `outstandingPayable` = ? WHERE `id` = ?',
                    [nextPaid, nextPayable, endorsedToSupplierId]
                  );
                }
              } catch (err: any) {
                if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
              }
              await insertSupplierTransactionStrictSql(conn, {
                id: `stx_3pbnc_${liveChq.id}_${Date.now()}`,
                supplierId: endorsedToSupplierId,
                supplierName: endSupName,
                locationId: chqLocationId,
                type: 'cheque_bounce_reversal',
                amount: currentEndorsedApplied,
                paymentMethod: 'cheque',
                referenceNumber: chqNumber,
                notes: `3rd-Party Customer Cheque #${chqNumber} (From: ${chqPartyName}) ${newStatus.toUpperCase()} — Recalculated payable +${currentEndorsedApplied.toFixed(2)}`,
                date: todayStr,
                createdBy: actorName,
              });
            } else if (newStatus === 'bounced') {
              await insertSupplierTransactionStrictSql(conn, {
                id: `stx_3pbnc_${liveChq.id}_${Date.now()}`,
                supplierId: endorsedToSupplierId,
                supplierName: endorsedToSupplierName,
                locationId: chqLocationId,
                type: 'cheque_bounce_reversal',
                amount: 0,
                paymentMethod: 'cheque',
                referenceNumber: chqNumber,
                notes: `3rd-Party Customer Cheque #${chqNumber} (From: ${chqPartyName}) BOUNCED (${noteText || 'Dishonored'}) — Endorsed credit voided`,
                date: todayStr,
                createdBy: actorName,
              });
            }
            nextEndorsedApplied = 0;
            if (newStatus === 'bounced') nextEndorsedState = 'recalculated_on_bounce';
          }

          nextPartyApplied = 0;
          if (newStatus === 'bounced') nextAccountingState = 'recalculated_on_bounce';
        }

        const existingHistory = Array.isArray(liveChq.statusHistory) ? liveChq.statusHistory : [];
        const nextHistory = [
          ...existingHistory,
          {
            timestamp: nowTimeStr,
            status: newStatus,
            actor: actorName,
            notes: noteText || `Marked ${newStatus}`,
          },
        ];

        const nextCheque: Record<string, any> = {
          ...liveChq,
          status: newStatus,
          bankAccountId: isThirdPartyEndorsed ? null : effectiveClearBankId || liveChq.bankAccountId || null,
          accountingState: nextAccountingState,
          partyAccountDeltaApplied: nextPartyApplied,
          ...(nextEndorsedState !== undefined ? { endorsedAccountingState: nextEndorsedState } : {}),
          endorsedSupplierDeltaApplied: nextEndorsedApplied,
          bankBalanceApplied: nextBankApplied,
          replacedByChequeId: rawUpdatedCheque?.replacedByChequeId || liveChq.replacedByChequeId || null,
          clearedDate: newStatus === 'cleared' ? todayStr : newStatus === 'bounced' || newStatus === 'cancelled' || newStatus === 'returned' || newStatus === 'replaced' ? null : liveChq.clearedDate || null,
          bouncedDate: newStatus === 'bounced' ? todayStr : newStatus === 'cleared' ? null : liveChq.bouncedDate || null,
          bounceReason: newStatus === 'bounced' || newStatus === 'returned' ? (noteText || liveChq.bounceReason || 'Dishonored / Returned') : newStatus === 'cleared' ? null : liveChq.bounceReason || null,
          notes: noteText
            ? `${liveChq.notes ? liveChq.notes + ' | ' : ''}[${newStatus.toUpperCase()}] ${noteText}`
            : liveChq.notes || null,
          statusHistory: nextHistory,
          updatedAt: new Date().toISOString(),
        };

        // Schema-aware UPDATE on cheques with safe fallback for minimal SQL test tables
        const chqCols = await getTableCols(conn, 'cheques');
        await upsertMysqlFiltered(conn, 'cheques', chqCols, nextCheque, true, 'id');

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName,
            actorRole: session.role,
            branchId: chqLocationId,
            action: `CHEQUE_${String(newStatus).toUpperCase()}`,
            targetEntity: 'cheques',
            targetId: liveChq.id,
            newValue: {
              chequeNumber: chqNumber,
              amount: amt,
              journalEntryId,
              accountingState: nextAccountingState,
              partyAccountDeltaApplied: nextPartyApplied,
              endorsedSupplierDeltaApplied: nextEndorsedApplied,
              bankBalanceApplied: nextBankApplied,
            },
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

  const ALLOWED_CHEQUE_MGMT_ROLES = new Set(['super_admin', 'branch_admin', 'store_manager', 'accountant']);

  // POST /api/erp/cheques/register (Authoritative Standalone Cheque Registration — MySQL + Firestore parity)
  app.post('/api/erp/cheques/register', apiRateLimiter, async (req, res) => {
    const { cheque, deductImmediately, isPosDirect, idempotencyKey } = req.body || {};
    if (!cheque?.chequeNumber || !cheque?.partyName || !Number.isFinite(Number(cheque?.amount)) || Number(cheque?.amount) <= 0) {
      return res.status(400).json({ success: false, error: 'chequeNumber, partyName, and positive amount are required.' });
    }
    const locId = String(cheque.locationId || '').trim();
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    if (provider === 'firestore') {
      await runFirestoreErpTx(req, res, 'cash_operation', locId, async ({ db: fsDb, session }) => {
        if (!ALLOWED_CHEQUE_MGMT_ROLES.has(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot register cheques.`, 403);
        }
        const chqId = String(cheque.id || `chq_${Date.now()}_${Math.floor(Math.random() * 1000)}`);
        const chqNumber = String(cheque.chequeNumber).trim();
        const amt = validatePositiveMoneyAmount(cheque.amount, 'cheque.amount');
        const type = cheque.type === 'issued' ? 'issued' : 'received';
        const resolvedLoc = locId || session.assignedLocationId || 'loc-main';
        if (!userHasBranchAccess(session, resolvedLoc)) {
          throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Branch "${resolvedLoc}" access denied.`, 403);
        }
        const existingSnap = await fsDb.collection('cheques').where('chequeNumber', '==', chqNumber).get();
        if (existingSnap.docs.some((d) => d.id !== chqId)) {
          throw new RedTeamSecurityError('DUPLICATE_CHEQUE', `Cheque #${chqNumber} already exists.`, 409);
        }
        const record = {
          ...cheque,
          id: chqId,
          chequeNumber: chqNumber,
          type,
          amount: amt,
          locationId: resolvedLoc,
          status: cheque.status === 'deposited' ? 'deposited' : 'pending',
          updatedAt: new Date().toISOString(),
        };
        const cleanRecord = JSON.parse(JSON.stringify(record));
        await fsDb.runTransaction(async (tx) => {
          tx.set(fsDb.collection('cheques').doc(chqId), cleanRecord, { merge: true });
        });
        return { status: 'applied' as const, resultDocId: chqId, extra: { cheque: cleanRecord } };
      });
      return;
    }

    const chqId = String(cheque.id || `chq_${Date.now()}_${Math.floor(Math.random() * 1000)}`);
    await runMySqlErpTx(
      req,
      res,
      'cash_operation',
      locId,
      idempotencyKey || `chq_reg_${chqId}`,
      'cheque_register',
      async (conn, session) => {
        if (!ALLOWED_CHEQUE_MGMT_ROLES.has(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot register cheques.`, 403);
        }
        const resolvedLoc = locId || (session.assignedLocationId && session.assignedLocationId !== 'all' ? session.assignedLocationId : 'loc-main');
        if (!userHasBranchAccess(session, resolvedLoc)) {
          throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Branch "${resolvedLoc}" access denied.`, 403);
        }

        const amt = validatePositiveMoneyAmount(cheque.amount, 'cheque.amount');
        const chqNumber = String(cheque.chequeNumber).trim();
        const chqType: 'received' | 'issued' = cheque.type === 'issued' ? 'issued' : 'received';
        const resolvedPartyType = String(cheque.partyType || (chqType === 'issued' ? 'supplier' : 'customer'));
        const partyId = cheque.partyId ? String(cheque.partyId).trim() : '';
        const partyName = String(cheque.partyName || '').trim();
        const actorName = session.name || session.username || 'Staff';
        const now = new Date().toISOString();
        const dateOnly = now.slice(0, 10);
        const dateTime = now.replace('T', ' ').slice(0, 19);
        const deductNow = Boolean(deductImmediately) && !isPosDirect;

        let accountingState: string = isPosDirect ? 'pos_paid_direct' : 'pending_account';
        let partyAccountDeltaApplied = isPosDirect ? amt : 0;
        let linkedCustomerTxId: string | null = null;
        let linkedSupplierTxId: string | null = null;
        let updatedCustomer: Record<string, any> | undefined;
        let updatedCreditAccount: Record<string, any> | undefined;
        let newCreditTx: Record<string, any> | undefined;
        let updatedSupplier: Record<string, any> | undefined;
        let newSupplierTx: Record<string, any> | undefined;

        if (chqType === 'received' && resolvedPartyType === 'customer' && partyId) {
          let baseBalance = 0;
          let custName = partyName;
          let custPhone = '';
          let custLimit = 15000;
          try {
            const [cRows]: any = await conn.query(
              'SELECT * FROM `customers` WHERE id = ? LIMIT 1 FOR UPDATE',
              [partyId]
            );
            if (cRows?.[0]) {
              custName = String(cRows[0].name || partyName);
              custPhone = String(cRows[0].phone || '');
              custLimit = Number(cRows[0].creditLimit || 15000);
              baseBalance = roundMoney(Number(cRows[0].outstandingBalance || 0));
            }
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
          }

          let liveAcc: any = null;
          try {
            const [aRows]: any = await conn.query(
              'SELECT * FROM `customer_credit_accounts` WHERE customerId = ? LIMIT 1 FOR UPDATE',
              [partyId]
            );
            if (aRows?.[0]) {
              liveAcc = aRows[0];
              baseBalance = roundMoney(Number(liveAcc.outstandingBalance || baseBalance));
            }
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
          }

          const cctxId = String(cheque.linkedCustomerTxId || `cctx_chq_${Date.now()}_${Math.floor(Math.random() * 1000)}`);
          linkedCustomerTxId = cctxId;

          if (deductNow) {
            const newBalance = Math.max(0, roundMoney(baseBalance - amt));
            const nextPayRec = Math.max(0, roundMoney(Number(liveAcc?.totalPaymentsReceived || 0) + amt));
            const nextTotalSales = Math.max(roundMoney(Number(liveAcc?.totalCreditSales || 0)), roundMoney(newBalance + nextPayRec));
            accountingState = 'deducted_on_issue';
            partyAccountDeltaApplied = amt;

            try {
              await conn.query('UPDATE `customers` SET `outstandingBalance` = ? WHERE `id` = ?', [newBalance, partyId]);
              updatedCustomer = { id: partyId, outstandingBalance: newBalance };
            } catch (err: any) {
              if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
            }
            try {
              if (liveAcc) {
                await conn.query(
                  'UPDATE `customer_credit_accounts` SET `totalPaymentsReceived` = ?, `totalCreditSales` = ?, `outstandingBalance` = ?, `lastPaymentDate` = ?, `lastPaymentAmount` = ? WHERE `customerId` = ?',
                  [nextPayRec, nextTotalSales, newBalance, dateOnly, amt, partyId]
                );
              } else {
                await conn.query(
                  'INSERT INTO `customer_credit_accounts` (`customerId`, `customerName`, `customerPhone`, `creditLimit`, `creditPeriodDays`, `totalCreditSales`, `totalPaymentsReceived`, `outstandingBalance`, `isBlocked`, `lastPaymentDate`, `lastPaymentAmount`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)',
                  [partyId, custName, custPhone, custLimit, 30, nextTotalSales, nextPayRec, newBalance, dateOnly, amt]
                );
              }
              updatedCreditAccount = {
                customerId: partyId,
                customerName: custName,
                customerPhone: custPhone,
                creditLimit: custLimit,
                creditPeriodDays: liveAcc?.creditPeriodDays || 30,
                totalCreditSales: nextTotalSales,
                totalPaymentsReceived: nextPayRec,
                outstandingBalance: newBalance,
                isBlocked: Boolean(liveAcc?.isBlocked),
                lastPaymentDate: dateOnly,
                lastPaymentAmount: amt,
              };
            } catch (err: any) {
              if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
            }
            const desc = `Cheque #${chqNumber} (${cheque.bankName || 'Bank'}, Due ${cheque.dueDate || dateOnly}) received — Provisional settlement`;
            await createCustomerCreditTxSql(conn, {
              id: cctxId,
              customerId: partyId,
              locationId: resolvedLoc,
              type: 'payment_received',
              amount: amt,
              balanceAfter: newBalance,
              invoiceNumber: cheque.relatedInvoiceOrPo || null,
              receiptNumber: chqNumber,
              paymentMode: 'cheque',
              referenceNumber: chqNumber,
              description: desc,
              notes: desc,
              createdBy: actorName,
              handledBy: actorName,
              fromType: 'customer',
              fromDetails: `${custName} (Cheque #${chqNumber})`,
              toType: cheque.bankAccountId ? 'bank_account' : 'credit_ledger',
              toDetails: 'Cheque Vault (Pending Clearing)',
              bankAccountId: cheque.bankAccountId || null,
              date: dateTime,
            });
            newCreditTx = {
              id: cctxId,
              customerId: partyId,
              date: dateTime,
              type: 'payment_received',
              amount: amt,
              balanceAfter: newBalance,
              receiptNumber: chqNumber,
              paymentMode: 'cheque',
              notes: desc,
              handledBy: actorName,
            };
          } else {
            accountingState = isPosDirect ? 'pos_paid_direct' : 'pending_account';
            partyAccountDeltaApplied = isPosDirect ? amt : 0;
            if (!liveAcc && custName) {
              try {
                await conn.query(
                  'INSERT INTO `customer_credit_accounts` (`customerId`, `customerName`, `customerPhone`, `creditLimit`, `creditPeriodDays`, `totalCreditSales`, `totalPaymentsReceived`, `outstandingBalance`, `isBlocked`) VALUES (?, ?, ?, ?, 30, ?, 0, ?, 0)',
                  [partyId, custName, custPhone, custLimit, baseBalance, baseBalance]
                );
                updatedCreditAccount = {
                  customerId: partyId,
                  customerName: custName,
                  customerPhone: custPhone,
                  creditLimit: custLimit,
                  creditPeriodDays: 30,
                  totalCreditSales: baseBalance,
                  totalPaymentsReceived: 0,
                  outstandingBalance: baseBalance,
                  isBlocked: false,
                };
              } catch (err: any) {
                if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR' && err?.code !== 'ER_DUP_ENTRY') throw err;
              }
            }
            const desc = isPosDirect
              ? `POS Cheque #${chqNumber} (${amt.toFixed(2)}) received — Pending Clearing`
              : `Cheque #${chqNumber} (${amt.toFixed(2)}, Due ${cheque.dueDate || dateOnly}) added to account — Deducts when Passed`;
            await createCustomerCreditTxSql(conn, {
              id: cctxId,
              customerId: partyId,
              locationId: resolvedLoc,
              type: 'adjustment',
              amount: 0,
              balanceAfter: baseBalance,
              invoiceNumber: cheque.relatedInvoiceOrPo || null,
              receiptNumber: chqNumber,
              paymentMode: 'cheque',
              referenceNumber: chqNumber,
              description: desc,
              notes: desc,
              createdBy: actorName,
              handledBy: actorName,
              fromType: 'customer',
              fromDetails: `${custName} (Cheque #${chqNumber})`,
              toType: 'credit_ledger',
              toDetails: `Pending Clearing (${amt.toFixed(2)})`,
              bankAccountId: cheque.bankAccountId || null,
              date: dateTime,
            });
            newCreditTx = {
              id: cctxId,
              customerId: partyId,
              date: dateTime,
              type: 'adjustment',
              amount: 0,
              balanceAfter: baseBalance,
              receiptNumber: chqNumber,
              paymentMode: 'cheque',
              notes: desc,
              handledBy: actorName,
            };
          }
        } else if (chqType === 'issued' && (resolvedPartyType === 'supplier' || resolvedPartyType === 'weaver') && partyId) {
          let supName = partyName;
          let liveSup: any = null;
          try {
            const [sRows]: any = await conn.query(
              'SELECT * FROM `suppliers` WHERE id = ? LIMIT 1 FOR UPDATE',
              [partyId]
            );
            if (sRows?.[0]) {
              liveSup = sRows[0];
              supName = String(liveSup.name || partyName);
            }
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
          }

          const stxId = String(cheque.linkedSupplierTxId || `stx_chq_${Date.now()}_${Math.floor(Math.random() * 1000)}`);
          linkedSupplierTxId = stxId;

          if (deductNow) {
            accountingState = 'deducted_on_issue';
            partyAccountDeltaApplied = amt;
            if (liveSup) {
              const nextPaid = roundMoney(Number(liveSup.paidAmount || 0) + amt);
              const nextPayable = Math.max(0, roundMoney(Number(liveSup.outstandingPayable || 0) - amt));
              await conn.query(
                'UPDATE `suppliers` SET `paidAmount` = ?, `outstandingPayable` = ? WHERE `id` = ?',
                [nextPaid, nextPayable, partyId]
              );
              updatedSupplier = { id: partyId, paidAmount: nextPaid, outstandingPayable: nextPayable };
            }
            const noteTxt = `Issued Cheque #${chqNumber} (${cheque.bankName || 'Bank'}, Due ${cheque.dueDate || dateOnly}) — Provisional settlement`;
            await insertSupplierTransactionStrictSql(conn, {
              id: stxId,
              supplierId: partyId,
              supplierName: supName,
              locationId: resolvedLoc,
              type: 'payment_made',
              amount: amt,
              paymentMethod: 'cheque',
              referenceNumber: chqNumber,
              notes: noteTxt,
              date: dateOnly,
              createdBy: actorName,
            });
            newSupplierTx = {
              id: stxId,
              supplierId: partyId,
              supplierName: supName,
              date: dateOnly,
              type: 'payment_made',
              amount: amt,
              paymentMethod: 'cheque',
              referenceNumber: chqNumber,
              notes: noteTxt,
              locationId: resolvedLoc,
            };
          } else {
            accountingState = 'pending_account';
            partyAccountDeltaApplied = 0;
            const noteTxt = `Issued Cheque #${chqNumber} (${amt.toFixed(2)}, Due ${cheque.dueDate || dateOnly}) added to supplier account — Deducts when Passed`;
            await insertSupplierTransactionStrictSql(conn, {
              id: stxId,
              supplierId: partyId,
              supplierName: supName,
              locationId: resolvedLoc,
              type: 'payment_made',
              amount: 0,
              paymentMethod: 'cheque',
              referenceNumber: chqNumber,
              notes: noteTxt,
              date: dateOnly,
              createdBy: actorName,
            });
            newSupplierTx = {
              id: stxId,
              supplierId: partyId,
              supplierName: supName,
              date: dateOnly,
              type: 'payment_made',
              amount: 0,
              paymentMethod: 'cheque',
              referenceNumber: chqNumber,
              notes: noteTxt,
              locationId: resolvedLoc,
            };
          }
        } else {
          accountingState = 'pending_account';
          partyAccountDeltaApplied = 0;
        }

        const savedCheque: Record<string, any> = {
          ...cheque,
          id: chqId,
          chequeNumber: chqNumber,
          type: chqType,
          partyType: resolvedPartyType,
          partyId: partyId || null,
          partyName,
          locationId: resolvedLoc,
          amount: amt,
          status: cheque.status === 'deposited' ? 'deposited' : 'pending',
          issueDate: cheque.issueDate || dateOnly,
          dueDate: cheque.dueDate || dateOnly,
          bankName: cheque.bankName || 'Merchant Bank',
          bankAccountId: cheque.bankAccountId || null,
          accountingState,
          partyAccountDeltaApplied,
          linkedCustomerTxId,
          linkedSupplierTxId,
          bankBalanceApplied: 0,
          isThirdPartyEndorsed: false,
          reminderEnabled: Boolean(cheque.reminderEnabled),
          reminderDate: cheque.reminderDate || null,
          reminderDaysBefore: cheque.reminderDaysBefore !== undefined ? Number(cheque.reminderDaysBefore) : 2,
          reminderNotes: cheque.reminderNotes || null,
          statusHistory: Array.isArray(cheque.statusHistory) && cheque.statusHistory.length > 0
            ? cheque.statusHistory
            : [{ timestamp: dateTime, status: 'pending', actor: actorName, notes: `Cheque registered (${chqType})` }],
          updatedAt: now,
        };

        await insertChequeStrictSql(conn, savedCheque);

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName,
            actorRole: session.role,
            branchId: resolvedLoc,
            action: 'CHEQUE_REGISTERED',
            targetEntity: 'cheques',
            targetId: chqId,
            newValue: { chequeNumber: chqNumber, amount: amt, type: chqType, accountingState },
            referenceTxId: chqNumber,
          })
        );

        return {
          docId: chqId,
          extra: {
            cheque: savedCheque,
            updatedCustomer,
            updatedCreditAccount,
            newCreditTx,
            updatedSupplier,
            newSupplierTx,
            auditEventId: audit.id,
          },
        };
      }
    );
  });

  // POST /api/erp/cheques/endorse (Authoritative 3rd-Party Cheque Endorsement to Supplier)
  app.post('/api/erp/cheques/endorse', apiRateLimiter, async (req, res) => {
    const { chequeId, supplierId, endorsedDate, notes, deductSupplierImmediately, idempotencyKey } = req.body || {};
    const resolvedChequeId = String(chequeId || '').trim();
    const resolvedSupplierId = String(supplierId || '').trim();
    if (!resolvedChequeId || !resolvedSupplierId) {
      return res.status(400).json({ success: false, error: 'chequeId and supplierId are required.' });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    if (provider === 'firestore') {
      await runFirestoreErpTx(req, res, 'cash_operation', '', async ({ db: fsDb, session }) => {
        if (!ALLOWED_CHEQUE_MGMT_ROLES.has(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot endorse cheques.`, 403);
        }
        const chqRef = fsDb.collection('cheques').doc(resolvedChequeId);
        const supRef = fsDb.collection('suppliers').doc(resolvedSupplierId);
        const [chqSnap, supSnap] = await Promise.all([chqRef.get(), supRef.get()]);
        if (!chqSnap.exists) throw new RedTeamSecurityError('CHEQUE_NOT_FOUND', 'Cheque not found.', 404);
        if (!supSnap.exists) throw new RedTeamSecurityError('SUPPLIER_NOT_FOUND', 'Supplier not found.', 404);
        const chq = chqSnap.data() as any;
        const sup = supSnap.data() as any;
        if (!userHasBranchAccess(session, String(chq.locationId || ''))) {
          throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', 'Cross-branch endorsement blocked.', 403);
        }
        if (chq.type !== 'received' || chq.isThirdPartyEndorsed || (chq.status !== 'pending' && chq.status !== 'deposited')) {
          throw new RedTeamSecurityError('INVALID_CHEQUE_TRANSITION', 'Cheque is not eligible for 3rd-party endorsement.', 409);
        }
        const amt = validatePositiveMoneyAmount(chq.amount, 'cheque.amount');
        const deductNow = Boolean(deductSupplierImmediately);
        const effDate = String(endorsedDate || new Date().toISOString().slice(0, 10));
        const stxId = `stx_3p_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        const updatedCheque = {
          ...chq,
          isThirdPartyEndorsed: true,
          endorsedToSupplierId: sup.id,
          endorsedToSupplierName: sup.name,
          endorsedDate: effDate,
          endorsedBy: session.name || session.username,
          endorsedNotes: notes || undefined,
          endorsedAccountingState: deductNow ? 'deducted_on_issue' : 'pending_account',
          endorsedSupplierDeltaApplied: deductNow ? amt : 0,
          endorsedSupplierTxId: stxId,
          bankAccountId: undefined,
          updatedAt: new Date().toISOString(),
        };
        const cleanCheque = JSON.parse(JSON.stringify(updatedCheque));
        const cleanSupplier = JSON.parse(JSON.stringify({
          ...sup,
          paidAmount: roundMoney(Number(sup.paidAmount || 0) + amt),
          outstandingPayable: Math.max(0, roundMoney(Number(sup.outstandingPayable || 0) - amt)),
        }));
        await fsDb.runTransaction(async (tx) => {
          tx.set(chqRef, cleanCheque, { merge: true });
          if (deductNow) {
            tx.set(supRef, cleanSupplier, { merge: true });
          }
        });
        return { status: 'applied' as const, resultDocId: resolvedChequeId, extra: { cheque: cleanCheque } };
      });
      return;
    }

    await runMySqlErpTx(
      req,
      res,
      'cash_operation',
      '',
      idempotencyKey || `chq_endorse_${resolvedChequeId}`,
      'cheque_endorse',
      async (conn, session) => {
        if (!ALLOWED_CHEQUE_MGMT_ROLES.has(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot endorse cheques.`, 403);
        }
        const [chqRows]: any = await conn.query('SELECT * FROM `cheques` WHERE id = ? LIMIT 1 FOR UPDATE', [resolvedChequeId]);
        const liveChqRaw = chqRows?.[0];
        if (!liveChqRaw) {
          throw new RedTeamSecurityError('CHEQUE_NOT_FOUND', `Cheque "${resolvedChequeId}" not found.`, 404);
        }
        const liveChq = parseRowJsonFields(liveChqRaw);
        const chqLoc = String(liveChq.locationId || '');
        if (chqLoc && !userHasBranchAccess(session, chqLoc)) {
          throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cheque "${resolvedChequeId}" belongs to branch "${chqLoc}".`, 403);
        }
        if (
          liveChq.type !== 'received' ||
          Boolean(liveChq.isThirdPartyEndorsed) ||
          (liveChq.status !== 'pending' && liveChq.status !== 'deposited' && liveChq.status !== 'on_hold')
        ) {
          throw new RedTeamSecurityError(
            'INVALID_CHEQUE_TRANSITION',
            'Only un-cleared, non-endorsed received cheques (Pending or Deposited) can be distributed to a supplier.',
            409
          );
        }

        const [supRows]: any = await conn.query('SELECT * FROM `suppliers` WHERE id = ? LIMIT 1 FOR UPDATE', [resolvedSupplierId]);
        const liveSup = supRows?.[0];
        if (!liveSup) {
          throw new RedTeamSecurityError('SUPPLIER_NOT_FOUND', `Supplier "${resolvedSupplierId}" not found.`, 404);
        }
        if (liveSup.locationId && String(liveSup.locationId) !== 'all' && !userHasBranchAccess(session, String(liveSup.locationId))) {
          throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Supplier "${resolvedSupplierId}" belongs to another branch.`, 403);
        }

        const amt = validatePositiveMoneyAmount(liveChq.amount, 'cheque.amount');
        const actorName = session.name || session.username || 'Staff';
        const now = new Date().toISOString();
        const effEndorseDate = String(endorsedDate || now.slice(0, 10));
        const nowTimeStr = now.replace('T', ' ').slice(0, 19);
        const deductNow = Boolean(deductSupplierImmediately);
        const stxId = `stx_3p_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        const chqNumber = String(liveChq.chequeNumber || liveChq.id);
        let updatedSupplier: Record<string, any> | undefined;

        if (deductNow) {
          const nextPaid = roundMoney(Number(liveSup.paidAmount || 0) + amt);
          const nextPayable = Math.max(0, roundMoney(Number(liveSup.outstandingPayable || 0) - amt));
          await conn.query('UPDATE `suppliers` SET `paidAmount` = ?, `outstandingPayable` = ? WHERE `id` = ?', [
            nextPaid,
            nextPayable,
            resolvedSupplierId,
          ]);
          updatedSupplier = { id: resolvedSupplierId, paidAmount: nextPaid, outstandingPayable: nextPayable };
        }

        const txNote = deductNow
          ? `Paid via 3rd-Party Customer Cheque #${chqNumber} (From: ${liveChq.partyName}) — Provisional settlement${notes ? ` • ${notes}` : ''}`
          : `3rd-Party Customer Cheque #${chqNumber} (${amt.toFixed(2)} from ${liveChq.partyName}) endorsed to ${liveSup.name} — Deducts when Passed${notes ? ` • ${notes}` : ''}`;

        await insertSupplierTransactionStrictSql(conn, {
          id: stxId,
          supplierId: resolvedSupplierId,
          supplierName: String(liveSup.name || ''),
          locationId: chqLoc,
          type: 'payment_made',
          amount: deductNow ? amt : 0,
          paymentMethod: 'cheque',
          referenceNumber: chqNumber,
          notes: txNote,
          date: effEndorseDate,
          createdBy: actorName,
        });

        const existingHistory = Array.isArray(liveChq.statusHistory) ? liveChq.statusHistory : [];
        const updatedCheque: Record<string, any> = {
          ...liveChq,
          isThirdPartyEndorsed: true,
          endorsedToSupplierId: resolvedSupplierId,
          endorsedToSupplierName: String(liveSup.name || ''),
          endorsedDate: effEndorseDate,
          endorsedBy: actorName,
          endorsedNotes: notes || null,
          endorsedAccountingState: deductNow ? 'deducted_on_issue' : 'pending_account',
          endorsedSupplierDeltaApplied: deductNow ? amt : 0,
          endorsedSupplierTxId: stxId,
          bankAccountId: null,
          notes: `${liveChq.notes ? liveChq.notes + ' | ' : ''}Endorsed to Supplier: ${liveSup.name}${notes ? ` (${notes})` : ''}`,
          statusHistory: [
            ...existingHistory,
            { timestamp: nowTimeStr, status: liveChq.status, actor: actorName, notes: `3rd-Party Cheque distributed/endorsed to Supplier ${liveSup.name}` },
          ],
          updatedAt: now,
        };

        const chqCols = await getTableCols(conn, 'cheques');
        await upsertMysqlFiltered(conn, 'cheques', chqCols, { ...updatedCheque, isThirdPartyEndorsed: 1 }, true, 'id');

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName,
            actorRole: session.role,
            branchId: chqLoc,
            action: 'CHEQUE_ENDORSED',
            targetEntity: 'cheques',
            targetId: resolvedChequeId,
            newValue: {
              chequeNumber: chqNumber,
              endorsedToSupplierId: resolvedSupplierId,
              endorsedSupplierDeltaApplied: deductNow ? amt : 0,
            },
            referenceTxId: chqNumber,
          })
        );

        return {
          docId: resolvedChequeId,
          extra: {
            cheque: updatedCheque,
            updatedSupplier,
            newSupplierTx: {
              id: stxId,
              supplierId: resolvedSupplierId,
              supplierName: liveSup.name,
              date: effEndorseDate,
              type: 'payment_made',
              amount: deductNow ? amt : 0,
              paymentMethod: 'cheque',
              referenceNumber: chqNumber,
              notes: txNote,
              locationId: chqLoc,
            },
            auditEventId: audit.id,
          },
        };
      }
    );
  });

  // POST /api/erp/cheques/delete (Authoritative Cheque Deletion with Account & Bank Reversal)
  app.post('/api/erp/cheques/delete', apiRateLimiter, async (req, res) => {
    const resolvedChequeId = String(req.body?.chequeId || '').trim();
    if (!resolvedChequeId) {
      return res.status(400).json({ success: false, error: 'chequeId is required.' });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    if (provider === 'firestore') {
      await runFirestoreErpTx(req, res, 'cash_operation', '', async ({ db: fsDb, session }) => {
        if (!ALLOWED_CHEQUE_MGMT_ROLES.has(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot delete cheques.`, 403);
        }
        const chqRef = fsDb.collection('cheques').doc(resolvedChequeId);
        const snap = await chqRef.get();
        if (!snap.exists) {
          return { status: 'applied' as const, resultDocId: resolvedChequeId, extra: { deletedChequeId: resolvedChequeId } };
        }
        const liveChq = snap.data() as any;
        if (!userHasBranchAccess(session, String(liveChq.locationId || ''))) {
          throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', 'Cross-branch cheque delete denied.', 403);
        }
        await fsDb.runTransaction(async (tx) => {
          tx.delete(chqRef);
        });
        return { status: 'applied' as const, resultDocId: resolvedChequeId, extra: { deletedChequeId: resolvedChequeId } };
      });
      return;
    }

    await runMySqlErpTx(
      req,
      res,
      'cash_operation',
      '',
      req.body?.idempotencyKey || `chq_del_${resolvedChequeId}`,
      'cheque_delete',
      async (conn, session) => {
        if (!ALLOWED_CHEQUE_MGMT_ROLES.has(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot delete cheques.`, 403);
        }
        const [chqRows]: any = await conn.query('SELECT * FROM `cheques` WHERE id = ? LIMIT 1 FOR UPDATE', [resolvedChequeId]);
        const liveChqRaw = chqRows?.[0];
        if (!liveChqRaw) {
          return { docId: resolvedChequeId, extra: { deletedChequeId: resolvedChequeId, alreadyDeleted: true } };
        }
        const liveChq = parseRowJsonFields(liveChqRaw);
        const chqLoc = String(liveChq.locationId || '');
        if (chqLoc && !userHasBranchAccess(session, chqLoc)) {
          throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cheque "${resolvedChequeId}" belongs to branch "${chqLoc}".`, 403);
        }

        const actorName = session.name || session.username || 'Staff';
        const todayStr = new Date().toISOString().slice(0, 10);
        const nowTimeStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
        const chqNumber = String(liveChq.chequeNumber || liveChq.id);
        const chqPartyId = liveChq.partyId ? String(liveChq.partyId) : '';
        const isIssued = liveChq.type === 'issued';
        const resolvedPartyType = String(liveChq.partyType || (isIssued ? 'supplier' : 'customer'));
        const partyDelta = roundMoney(Number(liveChq.partyAccountDeltaApplied || 0));
        const endorsedDelta = roundMoney(Number(liveChq.endorsedSupplierDeltaApplied || 0));
        const bankDelta = roundMoney(Number(liveChq.bankBalanceApplied || 0));

        if (partyDelta > 0 && chqPartyId) {
          if (isIssued && (resolvedPartyType === 'supplier' || resolvedPartyType === 'weaver')) {
            await conn.query(
              'UPDATE `suppliers` SET `paidAmount` = GREATEST(0, COALESCE(`paidAmount`, 0) - ?), `outstandingPayable` = COALESCE(`outstandingPayable`, 0) + ? WHERE `id` = ?',
              [partyDelta, partyDelta, chqPartyId]
            );
            await insertSupplierTransactionStrictSql(conn, {
              id: `stx_del_${liveChq.id}_${Date.now()}`,
              supplierId: chqPartyId,
              supplierName: String(liveChq.partyName || ''),
              locationId: chqLoc,
              type: 'cheque_bounce_reversal',
              amount: partyDelta,
              paymentMethod: 'cheque',
              referenceNumber: chqNumber,
              notes: `Issued Cheque #${chqNumber} deleted — Reverted ${partyDelta.toFixed(2)} payable deduction`,
              date: todayStr,
              createdBy: actorName,
            });
          } else if (!isIssued && resolvedPartyType === 'customer') {
            const wasPosDirect = liveChq.accountingState === 'pos_paid_direct';
            let nextBal = partyDelta;
            const [cRows]: any = await conn.query('SELECT outstandingBalance FROM `customers` WHERE id = ? LIMIT 1 FOR UPDATE', [chqPartyId]);
            if (cRows?.[0]) {
              nextBal = roundMoney(Number(cRows[0].outstandingBalance || 0) + partyDelta);
              await conn.query('UPDATE `customers` SET `outstandingBalance` = ? WHERE `id` = ?', [nextBal, chqPartyId]);
            }
            const [aRows]: any = await conn.query('SELECT outstandingBalance, totalPaymentsReceived, totalCreditSales FROM `customer_credit_accounts` WHERE customerId = ? LIMIT 1 FOR UPDATE', [chqPartyId]);
            if (aRows?.[0]) {
              nextBal = roundMoney(Number(aRows[0].outstandingBalance || 0) + partyDelta);
              const nextPayRec = wasPosDirect
                ? Number(aRows[0].totalPaymentsReceived || 0)
                : Math.max(0, roundMoney(Number(aRows[0].totalPaymentsReceived || 0) - partyDelta));
              const nextSales = Math.max(
                roundMoney(Number(aRows[0].totalCreditSales || 0) + (wasPosDirect ? partyDelta : 0)),
                roundMoney(nextBal + nextPayRec)
              );
              await conn.query(
                'UPDATE `customer_credit_accounts` SET `totalPaymentsReceived` = ?, `totalCreditSales` = ?, `outstandingBalance` = ? WHERE `customerId` = ?',
                [nextPayRec, nextSales, nextBal, chqPartyId]
              );
            }
            await createCustomerCreditTxSql(conn, {
              id: `cctx_del_${liveChq.id}_${Date.now()}`,
              customerId: chqPartyId,
              locationId: chqLoc,
              type: 'adjustment',
              amount: partyDelta,
              balanceAfter: nextBal,
              receiptNumber: chqNumber,
              paymentMode: 'cheque',
              referenceNumber: chqNumber,
              description: `Cheque #${chqNumber} deleted — Reverted +${partyDelta.toFixed(2)} to customer receivable`,
              notes: `Cheque #${chqNumber} deleted — Reverted +${partyDelta.toFixed(2)} to customer receivable`,
              createdBy: actorName,
              handledBy: actorName,
              date: nowTimeStr,
            });
          }
        }

        if (endorsedDelta > 0 && liveChq.endorsedToSupplierId) {
          const endId = String(liveChq.endorsedToSupplierId);
          await conn.query(
            'UPDATE `suppliers` SET `paidAmount` = GREATEST(0, COALESCE(`paidAmount`, 0) - ?), `outstandingPayable` = COALESCE(`outstandingPayable`, 0) + ? WHERE `id` = ?',
            [endorsedDelta, endorsedDelta, endId]
          );
          await insertSupplierTransactionStrictSql(conn, {
            id: `stx_3pdel_${liveChq.id}_${Date.now()}`,
            supplierId: endId,
            supplierName: String(liveChq.endorsedToSupplierName || ''),
            locationId: chqLoc,
            type: 'cheque_bounce_reversal',
            amount: endorsedDelta,
            paymentMethod: 'cheque',
            referenceNumber: chqNumber,
            notes: `3rd-Party Cheque #${chqNumber} deleted — Reverted ${endorsedDelta.toFixed(2)} supplier payable deduction`,
            date: todayStr,
            createdBy: actorName,
          });
        }

        if (bankDelta !== 0 && liveChq.bankAccountId) {
          await updateBankBalanceScopedSql(conn, {
            bankAccountId: String(liveChq.bankAccountId),
            branchId: chqLoc,
            deltaAmount: roundMoney(-bankDelta),
          });
        }

        await conn.query('DELETE FROM `cheques` WHERE `id` = ?', [resolvedChequeId]);

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName,
            actorRole: session.role,
            branchId: chqLoc,
            action: 'CHEQUE_DELETED',
            targetEntity: 'cheques',
            targetId: resolvedChequeId,
            previousValue: { chequeNumber: chqNumber, amount: liveChq.amount, status: liveChq.status },
            referenceTxId: chqNumber,
          })
        );

        return {
          docId: resolvedChequeId,
          extra: {
            deletedChequeId: resolvedChequeId,
            revertedPartyDelta: partyDelta,
            revertedEndorsedDelta: endorsedDelta,
            revertedBankDelta: bankDelta,
            auditEventId: audit.id,
          },
        };
      }
    );
  });

  // POST /api/erp/cheques/return-to-hand (Reverse 3rd-party endorsement & return cheque physically to In Hand)
  app.post('/api/erp/cheques/return-to-hand', apiRateLimiter, async (req, res) => {
    const resolvedChequeId = String(req.body?.chequeId || '').trim();
    const notes = String(req.body?.notes || '').trim();
    const idempotencyKey = req.body?.idempotencyKey;
    if (!resolvedChequeId) {
      return res.status(400).json({ success: false, error: 'chequeId is required.' });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;

    if (provider === 'firestore') {
      await runFirestoreErpTx(req, res, 'cash_operation', '', async ({ db: fsDb, session }) => {
        if (!ALLOWED_CHEQUE_MGMT_ROLES.has(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot return endorsed cheques.`, 403);
        }
        const chqRef = fsDb.collection('cheques').doc(resolvedChequeId);
        const snap = await chqRef.get();
        if (!snap.exists) {
          throw new RedTeamSecurityError('CHEQUE_NOT_FOUND', `Cheque "${resolvedChequeId}" not found.`, 404);
        }
        const liveChq = snap.data() as any;
        if (!userHasBranchAccess(session, String(liveChq.locationId || ''))) {
          throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', 'Cross-branch return-to-hand denied.', 403);
        }
        if (!liveChq.isThirdPartyEndorsed && liveChq.status !== 'endorsed') {
          throw new RedTeamSecurityError('INVALID_CHEQUE_TRANSITION', 'Cheque is not currently endorsed to a party.', 409);
        }
        if (liveChq.status === 'cleared' || liveChq.status === 'bounced' || liveChq.status === 'cancelled') {
          throw new RedTeamSecurityError('ALREADY_FINALIZED', `Cannot return finalized cheque (${liveChq.status}).`, 409);
        }
        const actorName = session.name || session.username || 'Staff';
        const nowTimeStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
        const prevSupplier = String(liveChq.endorsedToSupplierName || 'Party');
        const endorsedDelta = roundMoney(Number(liveChq.endorsedSupplierDeltaApplied || 0));
        const updatedCheque = JSON.parse(JSON.stringify({
          ...liveChq,
          status: 'pending',
          isThirdPartyEndorsed: false,
          endorsedToSupplierId: null,
          endorsedToSupplierName: null,
          endorsedDate: null,
          endorsedBy: null,
          endorsedNotes: null,
          endorsedAccountingState: null,
          endorsedSupplierDeltaApplied: 0,
          endorsedSupplierTxId: null,
          notes: `${liveChq.notes ? liveChq.notes + ' | ' : ''}Returned to Hand from ${prevSupplier}${notes ? ` (${notes})` : ''}`,
          statusHistory: [
            ...(Array.isArray(liveChq.statusHistory) ? liveChq.statusHistory : []),
            { timestamp: nowTimeStr, status: 'pending', actor: actorName, notes: `Returned to Hand from ${prevSupplier}${notes ? ` — ${notes}` : ''}` },
          ],
          updatedAt: new Date().toISOString(),
        }));
        await fsDb.runTransaction(async (tx) => {
          tx.set(chqRef, updatedCheque, { merge: true });
          if (endorsedDelta > 0 && liveChq.endorsedToSupplierId) {
            const supRef = fsDb.collection('suppliers').doc(String(liveChq.endorsedToSupplierId));
            const supSnap = await supRef.get();
            if (supSnap.exists) {
              const sup = supSnap.data() as any;
              tx.set(supRef, JSON.parse(JSON.stringify({
                ...sup,
                paidAmount: Math.max(0, roundMoney(Number(sup.paidAmount || 0) - endorsedDelta)),
                outstandingPayable: roundMoney(Number(sup.outstandingPayable || 0) + endorsedDelta),
              })), { merge: true });
            }
          }
        });
        return { status: 'applied' as const, resultDocId: resolvedChequeId, extra: { cheque: updatedCheque } };
      });
      return;
    }

    await runMySqlErpTx(
      req,
      res,
      'cash_operation',
      '',
      idempotencyKey || `chq_return_${resolvedChequeId}_${Date.now()}`,
      'cheque_return_to_hand',
      async (conn, session) => {
        if (!ALLOWED_CHEQUE_MGMT_ROLES.has(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot return endorsed cheques.`, 403);
        }
        const [chqRows]: any = await conn.query('SELECT * FROM `cheques` WHERE id = ? LIMIT 1 FOR UPDATE', [resolvedChequeId]);
        const liveChqRaw = chqRows?.[0];
        if (!liveChqRaw) {
          throw new RedTeamSecurityError('CHEQUE_NOT_FOUND', `Cheque "${resolvedChequeId}" not found.`, 404);
        }
        const liveChq = parseRowJsonFields(liveChqRaw);
        const chqLoc = String(liveChq.locationId || '');
        if (chqLoc && !userHasBranchAccess(session, chqLoc)) {
          throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Cheque "${resolvedChequeId}" belongs to branch "${chqLoc}".`, 403);
        }
        if (!liveChq.isThirdPartyEndorsed && liveChq.status !== 'endorsed') {
          throw new RedTeamSecurityError('INVALID_CHEQUE_TRANSITION', 'Cheque is not currently endorsed to a party.', 409);
        }
        if (liveChq.status === 'cleared' || liveChq.status === 'bounced' || liveChq.status === 'cancelled' || liveChq.status === 'returned' || liveChq.status === 'replaced') {
          throw new RedTeamSecurityError('ALREADY_FINALIZED', `Cannot return finalized cheque (${liveChq.status}).`, 409);
        }

        const actorName = session.name || session.username || 'Staff';
        const todayStr = new Date().toISOString().slice(0, 10);
        const nowTimeStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
        const chqNumber = String(liveChq.chequeNumber || liveChq.id);
        const prevSupId = liveChq.endorsedToSupplierId ? String(liveChq.endorsedToSupplierId) : '';
        const prevSupName = String(liveChq.endorsedToSupplierName || 'Party');
        const endorsedDelta = roundMoney(Number(liveChq.endorsedSupplierDeltaApplied || 0));

        let updatedSupplier: Record<string, any> | undefined;
        let newSupplierTx: Record<string, any> | undefined;
        if (prevSupId && endorsedDelta > 0) {
          const [supRows]: any = await conn.query('SELECT * FROM `suppliers` WHERE id = ? LIMIT 1 FOR UPDATE', [prevSupId]);
          const liveSup = supRows?.[0];
          if (liveSup) {
            const nextPaid = Math.max(0, roundMoney(Number(liveSup.paidAmount || 0) - endorsedDelta));
            const nextPayable = roundMoney(Number(liveSup.outstandingPayable || 0) + endorsedDelta);
            await conn.query('UPDATE `suppliers` SET `paidAmount` = ?, `outstandingPayable` = ? WHERE `id` = ?', [nextPaid, nextPayable, prevSupId]);
            updatedSupplier = { ...liveSup, paidAmount: nextPaid, outstandingPayable: nextPayable };
          }
          const stxId = `stx_3pret_${resolvedChequeId}_${Date.now()}`;
          const txNotes = `3rd-Party Cheque #${chqNumber} returned to hand from ${prevSupName} — Reverted ${endorsedDelta.toFixed(2)} payable deduction${notes ? ` (${notes})` : ''}`;
          await insertSupplierTransactionStrictSql(conn, {
            id: stxId,
            supplierId: prevSupId,
            supplierName: prevSupName,
            locationId: chqLoc,
            type: 'cheque_bounce_reversal',
            amount: endorsedDelta,
            paymentMethod: 'cheque',
            referenceNumber: chqNumber,
            notes: txNotes,
            date: todayStr,
            createdBy: actorName,
          });
          newSupplierTx = {
            id: stxId,
            supplierId: prevSupId,
            supplierName: prevSupName,
            date: todayStr,
            type: 'cheque_bounce_reversal',
            amount: endorsedDelta,
            paymentMethod: 'cheque',
            referenceNumber: chqNumber,
            notes: txNotes,
            locationId: chqLoc,
          };
        }

        const existingHistory = Array.isArray(liveChq.statusHistory) ? liveChq.statusHistory : [];
        const updatedCheque: Record<string, any> = {
          ...liveChq,
          status: 'pending',
          isThirdPartyEndorsed: false,
          endorsedToSupplierId: null,
          endorsedToSupplierName: null,
          endorsedDate: null,
          endorsedBy: null,
          endorsedNotes: null,
          endorsedAccountingState: null,
          endorsedSupplierDeltaApplied: 0,
          endorsedSupplierTxId: null,
          notes: `${liveChq.notes ? liveChq.notes + ' | ' : ''}Returned to Hand from ${prevSupName}${notes ? ` (${notes})` : ''}`,
          statusHistory: [
            ...existingHistory,
            { timestamp: nowTimeStr, status: 'pending', actor: actorName, notes: `Returned to Hand from ${prevSupName}${notes ? ` — ${notes}` : ''}` },
          ],
          updatedAt: new Date().toISOString(),
        };

        const chqCols = await getTableCols(conn, 'cheques');
        await upsertMysqlFiltered(conn, 'cheques', chqCols, { ...updatedCheque, isThirdPartyEndorsed: 0 }, true, 'id');

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName,
            actorRole: session.role,
            branchId: chqLoc,
            action: 'CHEQUE_RETURNED_TO_HAND',
            targetEntity: 'cheques',
            targetId: resolvedChequeId,
            previousValue: { endorsedToSupplierId: prevSupId, endorsedSupplierDeltaApplied: endorsedDelta },
            newValue: { status: 'pending', isThirdPartyEndorsed: false },
            referenceTxId: chqNumber,
          })
        );

        return {
          docId: resolvedChequeId,
          extra: {
            cheque: updatedCheque,
            updatedSupplier,
            newSupplierTx,
            auditEventId: audit.id,
          },
        };
      }
    );
  });

  // POST /api/erp/cheques/bulk-status (Bulk status update for non-accounting workflow stages)
  app.post('/api/erp/cheques/bulk-status', apiRateLimiter, async (req, res) => {
    const chequeIds: string[] = Array.isArray(req.body?.chequeIds)
      ? req.body.chequeIds.map((id: any) => String(id || '').trim()).filter(Boolean)
      : [];
    const targetStatus = String(req.body?.newStatus || '').trim();
    const notes = String(req.body?.notes || '').trim();
    if (chequeIds.length === 0 || chequeIds.length > 100) {
      return res.status(400).json({ success: false, error: 'Provide 1–100 chequeIds.' });
    }
    if (!['deposited', 'presented', 'on_hold', 'pending'].includes(targetStatus)) {
      return res.status(400).json({
        success: false,
        error: 'Bulk endpoint supports deposited, presented, on_hold, or pending. Clear cheques individually with bank selection.',
      });
    }
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider !== 'mysql') {
      return res.status(409).json({ success: false, code: 'AUTHORITATIVE_BACKEND_MISMATCH', error: 'Use /api/erp/cheques/status per cheque in Firestore mode.' });
    }
    await runMySqlErpTx(
      req,
      res,
      'cash_operation',
      '',
      req.body?.idempotencyKey || `chq_bulk_${targetStatus}_${Date.now()}`,
      'cheque_bulk_status',
      async (conn, session) => {
        if (!ALLOWED_CHEQUE_MGMT_ROLES.has(session.role)) {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot bulk-update cheques.`, 403);
        }
        const allowedFrom: Record<string, Set<string>> = {
          deposited: new Set(['pending', 'on_hold']),
          presented: new Set(['pending', 'on_hold', 'deposited']),
          on_hold: new Set(['pending', 'deposited', 'presented']),
          pending: new Set(['on_hold']),
        };
        const chqCols = await getTableCols(conn, 'cheques');
        const actorName = session.name || session.username || 'Staff';
        const nowTimeStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
        const updatedCheques: Record<string, any>[] = [];
        const skipped: Array<{ id: string; reason: string }> = [];

        for (const cid of chequeIds) {
          const [rows]: any = await conn.query('SELECT * FROM `cheques` WHERE id = ? LIMIT 1 FOR UPDATE', [cid]);
          const raw = rows?.[0];
          if (!raw) {
            skipped.push({ id: cid, reason: 'Not found' });
            continue;
          }
          const live = parseRowJsonFields(raw);
          if (live.locationId && !userHasBranchAccess(session, String(live.locationId))) {
            skipped.push({ id: cid, reason: 'Branch denied' });
            continue;
          }
          const curStatus = String(live.status || 'pending');
          if (!allowedFrom[targetStatus].has(curStatus)) {
            skipped.push({ id: cid, reason: `Cannot move from ${curStatus} to ${targetStatus}` });
            continue;
          }
          const history = Array.isArray(live.statusHistory) ? live.statusHistory : [];
          const nextChq = {
            ...live,
            status: targetStatus,
            notes: notes ? `${live.notes ? live.notes + ' | ' : ''}[${targetStatus.toUpperCase()}] ${notes}` : live.notes || null,
            statusHistory: [...history, { timestamp: nowTimeStr, status: targetStatus, actor: actorName, notes: notes || `Bulk marked ${targetStatus}` }],
            updatedAt: new Date().toISOString(),
          };
          await upsertMysqlFiltered(conn, 'cheques', chqCols, nextChq, true, 'id');
          updatedCheques.push(nextChq);
        }

        const audit = await insertAuditEventSql(
          conn,
          buildImmutableAuditEvent({
            actorId: session.staffId,
            actorName,
            actorRole: session.role,
            branchId: session.role === 'super_admin' ? 'all' : session.assignedLocationId || 'all',
            action: 'CHEQUE_BULK_STATUS',
            targetEntity: 'cheques',
            targetId: chequeIds[0],
            newValue: { targetStatus, updatedCount: updatedCheques.length, skippedCount: skipped.length },
          })
        );
        return {
          docId: chequeIds[0],
          extra: {
            updatedCheques,
            updatedCount: updatedCheques.length,
            skipped,
            auditEventId: audit.id,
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
          postingDate: entry.postingDate,
          locationId: headerBranch,
          sourceModule: 'manual_journal',
          sourceDocumentId: entry.sourceDocumentId,
          sourceReference: entry.sourceReference,
          description: entry.description,
          lines: entry.lines,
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
          id: String(fiscalPeriod.id),
          code: String(fiscalPeriod.code || fiscalPeriod.id),
          name: String(fiscalPeriod.name || fiscalPeriod.id),
          startDate: String(fiscalPeriod.startDate || ''),
          endDate: String(fiscalPeriod.endDate || ''),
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

  // POST /api/erp/activity-logs/save (Authenticated Append-Only Operational Activity Stream)
  app.post('/api/erp/activity-logs/save', apiRateLimiter, async (req, res) => {
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider !== 'firestore') {
      return res.status(409).json({
        success: false,
        code: 'AUTHORITATIVE_BACKEND_MISMATCH',
        error: 'Firestore activity log endpoint is blocked while MySQL is the active authoritative backend.',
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
      const rawLog = req.body?.log;
      if (!rawLog || typeof rawLog !== 'object' || Array.isArray(rawLog)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_ACTIVITY_LOG',
          error: 'Activity log payload object is required.',
        });
      }
      const docId = String(rawLog.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_DOC_ID',
          error: 'Invalid activity log document ID.',
        });
      }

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

      const requestedBranch = String(rawLog.locationId || '').trim();
      let stampedBranch = liveStaff.assignedLocationId || 'all';
      if (liveStaff.role === 'super_admin' || liveStaff.assignedLocationId === 'all') {
        stampedBranch = (requestedBranch || 'all').slice(0, 50);
      } else if (requestedBranch && requestedBranch !== 'all') {
        if (!userHasBranchAccess(liveSession, requestedBranch)) {
          return res.status(403).json({
            success: false,
            code: 'BRANCH_SCOPE_DENIED',
            error: `Cannot write activity log for branch "${requestedBranch}".`,
          });
        }
        stampedBranch = requestedBranch;
      }

      const FORBIDDEN_ACTIVITY_KEYS = new Set([
        'approvedById',
        'approvedByName',
        'overrideTokenId',
        'overrideClaims',
        'previousValue',
        'newValue',
      ]);
      const sanitizeMeta = (meta: unknown): Record<string, any> | undefined => {
        if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return undefined;
        const clean: Record<string, any> = {};
        let count = 0;
        for (const [k, v] of Object.entries(meta as Record<string, any>)) {
          if (count >= 40) break;
          if (FORBIDDEN_ACTIVITY_KEYS.has(k) || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
          if (v === undefined) continue;
          if (typeof v === 'string') clean[k] = v.slice(0, 500);
          else if (typeof v === 'number' || typeof v === 'boolean' || v === null) clean[k] = v;
          count += 1;
        }
        return Object.keys(clean).length > 0 ? clean : undefined;
      };

      const safeMetadata = sanitizeMeta(rawLog.metadata);
      const serverCreatedAt = new Date().toISOString();
      const record: Record<string, any> = {
        id: docId,
        timestamp: String(rawLog.timestamp || serverCreatedAt).slice(0, 64),
        actorId: liveStaff.id,
        operatorId: liveStaff.id,
        actorRole: liveStaff.role,
        operatorName: String(liveStaff.name || liveStaff.username || 'Staff').slice(0, 120),
        locationId: stampedBranch,
        actionType: String(rawLog.actionType || 'system').slice(0, 100),
        summary: String(rawLog.summary || '').slice(0, 200),
        isDeletedAction: Boolean(rawLog.isDeletedAction),
        isEditedAction: Boolean(rawLog.isEditedAction),
        createdAt: serverCreatedAt,
      };
      if (typeof rawLog.details === 'string' && rawLog.details.length > 0) {
        record.details = rawLog.details.slice(0, 4000);
      }
      if (typeof rawLog.referenceId === 'string' && rawLog.referenceId.length > 0) {
        record.referenceId = rawLog.referenceId.slice(0, 128);
      }
      if (typeof rawLog.severity === 'string' && rawLog.severity.length > 0) {
        record.severity = rawLog.severity.slice(0, 32);
      }
      if (typeof rawLog.alertCategory === 'string' && rawLog.alertCategory.length > 0) {
        record.alertCategory = rawLog.alertCategory.slice(0, 64);
      }
      if (safeMetadata) {
        record.metadata = safeMetadata;
      }

      const docRef = fsDb.collection('activityLogs').doc(docId);
      await fsDb.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        if (snap.exists) {
          throw new Error('IMMUTABLE_ACTIVITY_LOG: Activity log entry already exists.');
        }
        tx.set(docRef, record);
      });

      return res.json({ success: true, id: docId });
    } catch (err: any) {
      if (isFirestoreAdminPermissionError(err)) {
        return res.status(503).json({
          success: false,
          code: 'FIRESTORE_ADMIN_IAM_REQUIRED',
          error: 'Backend Firestore access requires Cloud IAM permission (roles/datastore.user).',
        });
      }
      const msg = String(err?.message || 'Activity log save failed.');
      if (msg.startsWith('IMMUTABLE_ACTIVITY_LOG')) {
        return res.status(409).json({
          success: false,
          code: 'IMMUTABLE_ACTIVITY_LOG',
          error: msg,
        });
      }
      return res.status(400).json({
        success: false,
        error: sanitizeServerErrorMessage(err, 'Activity log save failed.'),
      });
    }
  });

  // POST /api/erp/mysql/settings/save (Authoritative MySQL-only Store Settings persistence)
  app.post('/api/erp/mysql/settings/save', apiRateLimiter, async (req, res) => {
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider !== 'mysql') {
      return res.status(409).json({
        success: false,
        code: 'AUTHORITATIVE_BACKEND_MISMATCH',
        error: 'MySQL settings save endpoint is blocked while Firestore is the active authoritative backend.',
      });
    }
    const rawSettings = req.body?.settings;
    if (!rawSettings || typeof rawSettings !== 'object' || Array.isArray(rawSettings)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_SETTINGS',
        error: 'Settings payload object is required.',
      });
    }
    const idempotencyKey = String(req.body?.idempotencyKey || `mysql_settings_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    await runMySqlErpTx(req, res, undefined, 'all', idempotencyKey, 'mysql_settings_save', async (conn, session) => {
      if (session.role !== 'super_admin') {
        throw new RedTeamSecurityError('RBAC_FORBIDDEN', 'Only Super Admin can update global store settings.', 403);
      }
      const clean: Record<string, any> = sanitizePlainForDb(rawSettings);
      if (clean.dummyAdminSettings !== undefined) {
        const safeDummy = sanitizeDummyAdminSettings(clean.dummyAdminSettings);
        if (safeDummy) {
          clean.dummyAdminSettings = safeDummy;
        } else {
          delete clean.dummyAdminSettings;
        }
      }
      delete clean.apiKeys;
      delete clean.internalSecrets;
      Object.assign(clean, stripWhatsAppSecretsFromSettings(clean));
      if (clean.databaseConfig && typeof clean.databaseConfig === 'object') {
        clean.databaseConfig = {
          activeProvider: 'mysql',
          host: clean.databaseConfig.host || '',
          port: clean.databaseConfig.port || 3306,
          database: clean.databaseConfig.database || '',
          username: clean.databaseConfig.username || '',
          ssl: Boolean(clean.databaseConfig.ssl),
          password: '',
          connectionUri: '',
        };
      }
      const nowIso = new Date().toISOString();
      clean.lastSavedToDbAt = nowIso;
      const featureModules = clean.featureModules && typeof clean.featureModules === 'object' ? clean.featureModules : {};

      const colSet = await getTableCols(conn, 'store_settings');
      if (colSet.size === 0) {
        throw new RedTeamSecurityError(
          'SCHEMA_TABLE_MISSING',
          'Required MySQL table "store_settings" does not exist. Run database migrations first.',
          503
        );
      }
      if (!colSet.has('settingsJson')) {
        throw new RedTeamSecurityError(
          'SCHEMA_COLUMN_MISSING',
          'MySQL table "store_settings" is missing the "settingsJson" column. Run database migrations (migration_007+) so all settings persist reliably.',
          503
        );
      }
      const [existingRows]: any = await conn.query(
        'SELECT `id` FROM `store_settings` WHERE `id` = ? LIMIT 1 FOR UPDATE',
        ['global_config']
      );
      const exists = Boolean(existingRows?.[0]);
      const payload: Record<string, any> = {
        id: 'global_config',
        featureModules,
        settingsJson: clean,
        updatedAt: nowIso,
      };
      await upsertMysqlFiltered(
        conn,
        'store_settings',
        colSet,
        payload,
        exists,
        'id'
      );

      const audit = await insertAuditEventSql(
        conn,
        buildImmutableAuditEvent({
          actorId: session.staffId,
          actorName: session.name || session.username,
          actorRole: session.role,
          branchId: 'all',
          action: 'STORE_SETTINGS_UPDATED',
          targetEntity: 'store_settings',
          targetId: 'global_config',
          newValue: {
            hasSettingsJson: colSet.has('settingsJson'),
            vendorCategoriesCount: Array.isArray(clean.vendorCategories) ? clean.vendorCategories.length : undefined,
          },
          reason: 'Authoritative MySQL global store settings update',
        })
      );
      return { docId: 'global_config', extra: { updatedAt: nowIso, auditEventId: audit.id } };
    });
  });

  // POST /api/erp/mysql/activity-logs/save (Authoritative MySQL-only Append-Only Activity Stream)
  app.post('/api/erp/mysql/activity-logs/save', apiRateLimiter, async (req, res) => {
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider !== 'mysql') {
      return res.status(409).json({
        success: false,
        code: 'AUTHORITATIVE_BACKEND_MISMATCH',
        error: 'MySQL activity log endpoint is blocked while Firestore is the active authoritative backend.',
      });
    }
    const rawLog = req.body?.log;
    if (!rawLog || typeof rawLog !== 'object' || Array.isArray(rawLog)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_ACTIVITY_LOG',
        error: 'Activity log payload object is required.',
      });
    }
    const docId = String(rawLog.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_DOC_ID',
        error: 'Invalid activity log document ID.',
      });
    }
    const idempotencyKey = String(req.body?.idempotencyKey || `mysql_act_${docId}`);
    await runMySqlErpTx(req, res, undefined, String(rawLog.locationId || '').trim(), idempotencyKey, 'mysql_activity_log', async (conn, session) => {
      const stampedBranch =
        session.role === 'super_admin'
          ? String(rawLog.locationId || 'all').slice(0, 50)
          : String(session.assignedLocationId || 'unassigned').slice(0, 50);
      await insertActivityLogAppendOnlySql(conn, {
        id: docId,
        action: String(rawLog.actionType || rawLog.action || 'STAFF_ACTIVITY').slice(0, 100),
        summary: String(rawLog.summary || '').slice(0, 300),
        actorId: session.staffId,
        actorName: String(session.name || session.username || 'Staff').slice(0, 120),
        actorRole: session.role,
        branchId: stampedBranch,
        targetEntity: rawLog.targetEntity ? String(rawLog.targetEntity).slice(0, 80) : undefined,
        targetId: rawLog.referenceId || rawLog.targetId ? String(rawLog.referenceId || rawLog.targetId).slice(0, 128) : undefined,
        amount: rawLog.amount !== undefined ? Number(rawLog.amount) : undefined,
      });
      return { docId, extra: { id: docId } };
    });
  });

  // POST /api/erp/mysql/operational/commit (Authoritative MySQL-only Operational Writes with RBAC, Branch Scope & Immutability Guards)
  const MYSQL_OPERATIONAL_TABLE_MAP: Record<string, { table: string; pkCol: string }> = {
    staffUsers: { table: 'staff_users', pkCol: 'id' },
    staff_users: { table: 'staff_users', pkCol: 'id' },
    posShifts: { table: 'pos_shifts', pkCol: 'id' },
    pos_shifts: { table: 'pos_shifts', pkCol: 'id' },
    bankAccounts: { table: 'bank_accounts', pkCol: 'id' },
    bank_accounts: { table: 'bank_accounts', pkCol: 'id' },
    cashTransactions: { table: 'cash_transactions', pkCol: 'id' },
    cash_transactions: { table: 'cash_transactions', pkCol: 'id' },
    cheques: { table: 'cheques', pkCol: 'id' },
    tailoringOrders: { table: 'tailoring_orders', pkCol: 'id' },
    tailoring_orders: { table: 'tailoring_orders', pkCol: 'id' },
    purchaseOrders: { table: 'purchase_orders', pkCol: 'id' },
    purchase_orders: { table: 'purchase_orders', pkCol: 'id' },
    wholesaleOrders: { table: 'wholesale_orders', pkCol: 'id' },
    wholesale_orders: { table: 'wholesale_orders', pkCol: 'id' },
    inwardPurchaseOrders: { table: 'inward_purchase_orders', pkCol: 'id' },
    inward_purchase_orders: { table: 'inward_purchase_orders', pkCol: 'id' },
    goodsReceivedNotes: { table: 'goods_received_notes', pkCol: 'id' },
    goods_received_notes: { table: 'goods_received_notes', pkCol: 'id' },
    stockTransfers: { table: 'stock_transfers', pkCol: 'id' },
    stock_transfers: { table: 'stock_transfers', pkCol: 'id' },
    stockTransferNotes: { table: 'stock_transfer_notes', pkCol: 'id' },
    stock_transfer_notes: { table: 'stock_transfer_notes', pkCol: 'id' },
    returns: { table: 'returns', pkCol: 'id' },
    returnVouchers: { table: 'return_vouchers', pkCol: 'id' },
    return_vouchers: { table: 'return_vouchers', pkCol: 'id' },
    dayClosingReports: { table: 'day_closing_reports', pkCol: 'id' },
    day_closing_reports: { table: 'day_closing_reports', pkCol: 'id' },
    interBranchSettlements: { table: 'inter_branch_settlements', pkCol: 'id' },
    inter_branch_settlements: { table: 'inter_branch_settlements', pkCol: 'id' },
    supplierTransactions: { table: 'supplier_transactions', pkCol: 'id' },
    supplier_transactions: { table: 'supplier_transactions', pkCol: 'id' },
    customerCreditAccounts: { table: 'customer_credit_accounts', pkCol: 'customerId' },
    customer_credit_accounts: { table: 'customer_credit_accounts', pkCol: 'customerId' },
    customerCreditTxs: { table: 'customer_credit_txs', pkCol: 'id' },
    customer_credit_txs: { table: 'customer_credit_txs', pkCol: 'id' },
    fabricRemnants: { table: 'fabric_remnants', pkCol: 'id' },
    fabric_remnants: { table: 'fabric_remnants', pkCol: 'id' },
    handExchanges: { table: 'hand_exchanges', pkCol: 'id' },
    hand_exchanges: { table: 'hand_exchanges', pkCol: 'id' },
    systemAlerts: { table: 'system_alerts', pkCol: 'id' },
    system_alerts: { table: 'system_alerts', pkCol: 'id' },
    floatDiscrepancyAlerts: { table: 'float_discrepancy_alerts', pkCol: 'id' },
    float_discrepancy_alerts: { table: 'float_discrepancy_alerts', pkCol: 'id' },
    branchChats: { table: 'branch_chats', pkCol: 'id' },
    branch_chats: { table: 'branch_chats', pkCol: 'id' },
    terminalSessions: { table: 'terminal_sessions', pkCol: 'uid' },
    terminal_sessions: { table: 'terminal_sessions', pkCol: 'uid' },
    sales: { table: 'sales', pkCol: 'id' },
    fiscalPeriods: { table: 'fiscal_periods', pkCol: 'id' },
    fiscal_periods: { table: 'fiscal_periods', pkCol: 'id' },
    chartOfAccounts: { table: 'chart_of_accounts', pkCol: 'id' },
    chart_of_accounts: { table: 'chart_of_accounts', pkCol: 'id' },
    pricingRules: { table: 'pricing_rules', pkCol: 'id' },
    pricing_rules: { table: 'pricing_rules', pkCol: 'id' },
    warehouseLocations: { table: 'warehouse_locations', pkCol: 'id' },
    warehouse_locations: { table: 'warehouse_locations', pkCol: 'id' },
    locations: { table: 'locations', pkCol: 'id' },
    rfqs: { table: 'rfqs', pkCol: 'id' },
    supplierQuotations: { table: 'supplier_quotations', pkCol: 'id' },
    supplier_quotations: { table: 'supplier_quotations', pkCol: 'id' },
    storefrontOrders: { table: 'storefront_orders', pkCol: 'id' },
    storefront_orders: { table: 'storefront_orders', pkCol: 'id' },
    storefrontSessions: { table: 'storefront_sessions', pkCol: 'id' },
    storefront_sessions: { table: 'storefront_sessions', pkCol: 'id' },
    vendorReturns: { table: 'vendor_returns', pkCol: 'id' },
    vendor_returns: { table: 'vendor_returns', pkCol: 'id' },
    supplierPaymentReminders: { table: 'supplier_payment_reminders', pkCol: 'id' },
    supplier_payment_reminders: { table: 'supplier_payment_reminders', pkCol: 'id' },
    whatsAppNotifications: { table: 'whatsapp_notifications', pkCol: 'id' },
    whatsapp_notifications: { table: 'whatsapp_notifications', pkCol: 'id' },
    whatsAppCampaigns: { table: 'whatsapp_campaigns', pkCol: 'id' },
    whatsapp_campaigns: { table: 'whatsapp_campaigns', pkCol: 'id' },
    whatsAppCrmRules: { table: 'whatsapp_crm_rules', pkCol: 'id' },
    whatsapp_crm_rules: { table: 'whatsapp_crm_rules', pkCol: 'id' },
  };
  const MYSQL_FIN_OP_TABLES = new Set([
    'sales', 'returns', 'return_vouchers', 'cash_transactions', 'customer_credit_txs',
    'inter_branch_settlements', 'supplier_transactions', 'goods_received_notes',
    'inward_purchase_orders', 'stock_transfer_notes', 'stock_transfers', 'cheques',
    'day_closing_reports', 'bank_accounts',
  ]);
  const MYSQL_IMMUTABLE_OP_DELETE_TABLES = new Set([
    'sales', 'returns', 'customer_credit_txs', 'customer_credit_accounts',
    'inter_branch_settlements', 'goods_received_notes', 'day_closing_reports',
  ]);
  const MYSQL_PROTECTED_STAFF_FIELDS = new Set([
    'role', 'assignedLocationId', 'customPermissions', 'active', 'sessionVersion',
    'password', 'pin', 'passwordHash', 'pinHash', 'credentialSalt', 'permissions',
    'isSuperAdmin', 'isAdmin',
  ]);
  const MYSQL_PROTECTED_SHIFT_FIELDS = new Set([
    'openingFloat', 'expectedCash', 'closingCash', 'closingCashCounted', 'closingVariance',
    'cashExpenses', 'totalSales', 'totalCashSales', 'cashierId', 'locationId',
    'closedAt', 'endTime', 'status',
  ]);
  const MYSQL_PROTECTED_CREDIT_ACC_FIELDS = new Set([
    'outstandingBalance', 'totalCreditSales', 'totalPaymentsReceived', 'creditLimit', 'isBlocked',
  ]);
  const MYSQL_PROTECTED_SALE_FIELDS = new Set([
    'grandTotal', 'subtotal', 'taxAmount', 'discountAmount', 'paidAmount', 'status',
    'isVoided', 'locationId', 'saleChannel', 'invoiceNumber',
  ]);
  const MYSQL_PROTECTED_RETURN_FIELDS = new Set([
    'totalRefundValue', 'refundAmount', 'status', 'locationId', 'originalSaleId', 'saleChannel',
  ]);

  app.post('/api/erp/mysql/operational/commit', apiRateLimiter, async (req, res) => {
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider !== 'mysql') {
      return res.status(409).json({
        success: false,
        code: 'AUTHORITATIVE_BACKEND_MISMATCH',
        error: 'MySQL operational commit endpoint is blocked while Firestore is the active authoritative backend.',
      });
    }
    const operations: any[] = Array.isArray(req.body?.operations) ? req.body.operations : [];
    if (operations.length === 0 || operations.length > 200) {
      return res.status(400).json({
        success: false,
        code: 'VALIDATION_FAILED',
        error: 'Provide non-empty operations[] array (1-200 items).',
      });
    }
    const idempotencyKey = String(req.body?.idempotencyKey || `mysql_op_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    const isManagerOrAdmin = (r: string) => ['super_admin', 'branch_admin', 'store_manager'].includes(r);

    await runMySqlErpTx(req, res, undefined, '', idempotencyKey, 'mysql_operational_commit', async (conn, session) => {
      const colCache = new Map<string, Set<string>>();
      const getCachedCols = async (tbl: string) => {
        if (!colCache.has(tbl)) {
          colCache.set(tbl, await getTableCols(conn, tbl));
        }
        return colCache.get(tbl)!;
      };

      const appliedTargets: string[] = [];
      for (const rawOp of operations) {
        const op: 'set' | 'delete' = rawOp?.op === 'delete' ? 'delete' : 'set';
        const collectionName = String(rawOp?.collection || '').trim();
        const docId = String(rawOp?.docId || '').trim();
        const target = MYSQL_OPERATIONAL_TABLE_MAP[collectionName];
        if (!target) {
          throw new RedTeamSecurityError('FORBIDDEN_COLLECTION', `Direct operational mutation on "${collectionName}" is blocked.`, 403);
        }
        if (!isSafeMasterDocId(docId)) {
          throw new RedTeamSecurityError('VALIDATION_FAILED', `Invalid docId "${docId}" for "${collectionName}".`, 400);
        }
        const { table, pkCol } = target;
        const data: Record<string, any> = rawOp?.data && typeof rawOp.data === 'object' && !Array.isArray(rawOp.data)
          ? sanitizePlainForDb(rawOp.data)
          : {};

        // Never allow raw credential writes via operational commit
        if (table === 'staff_users') {
          const keys = Object.keys(data);
          const isSelfLastLogin =
            op === 'set' &&
            docId === session.staffId &&
            keys.length > 0 &&
            keys.every((k) => k === 'id' || k === 'lastLogin');
          if (!isSelfLastLogin) {
            if (keys.some((k) => MYSQL_PROTECTED_STAFF_FIELDS.has(k))) {
              throw new RedTeamSecurityError(
                'RBAC_FORBIDDEN',
                'Security-sensitive staffUsers fields cannot be modified via operational commit.',
                403
              );
            }
            if (session.role !== 'super_admin') {
              throw new RedTeamSecurityError(
                'RBAC_FORBIDDEN',
                'Only Super Admin may create, modify, or delete staffUsers records.',
                403
              );
            }
          }
        } else if (table === 'fiscal_periods' || table === 'chart_of_accounts') {
          if (session.role !== 'super_admin' && session.role !== 'accountant') {
            throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot mutate "${table}".`, 403);
          }
        } else if (table === 'pricing_rules') {
          if (!isManagerOrAdmin(session.role) && session.role !== 'accountant') {
            throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot mutate pricing_rules.`, 403);
          }
        } else if (table === 'rfqs' || table === 'supplier_quotations' || table === 'vendor_returns' || table === 'supplier_payment_reminders') {
          if (!isManagerOrAdmin(session.role) && session.role !== 'inventory_manager' && session.role !== 'accountant') {
            throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot mutate "${table}".`, 403);
          }
        } else if (table === 'whatsapp_campaigns') {
          if (!isManagerOrAdmin(session.role)) {
            throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Manager or Admin role required to mutate whatsapp_campaigns.`, 403);
          }
        } else if (table === 'whatsapp_crm_rules') {
          if (!isManagerOrAdmin(session.role) && session.role !== 'accountant') {
            throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Manager or Accountant role required to mutate whatsapp_crm_rules.`, 403);
          }
        } else if (table === 'whatsapp_notifications' && op === 'delete') {
          if (!isManagerOrAdmin(session.role)) {
            throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Manager or Admin role required to delete whatsapp_notifications.`, 403);
          }
        } else if (table === 'storefront_orders') {
          if (op === 'delete' && session.role !== 'super_admin') {
            throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Super Admin required to delete storefront_orders.`, 403);
          }
          if (session.role === 'auditor') {
            throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Auditor role cannot mutate storefront_orders.`, 403);
          }
        } else if (table === 'storefront_sessions') {
          if (!isManagerOrAdmin(session.role)) {
            throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Manager/Admin required to mutate or clear storefront_sessions.`, 403);
          }
        } else if (table === 'warehouse_locations' || table === 'locations') {
          if (session.role !== 'super_admin' && session.role !== 'branch_admin') {
            throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot mutate "${table}".`, 403);
          }
        } else if (MYSQL_FIN_OP_TABLES.has(table)) {
          if (!isManagerOrAdmin(session.role) && session.role !== 'accountant') {
            throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Direct mutation of "${table}" requires Manager/Admin/Accountant role.`, 403);
          }
        } else if (table === 'customer_credit_accounts') {
          if (!isManagerOrAdmin(session.role) && session.role !== 'accountant') {
            throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot mutate customer_credit_accounts.`, 403);
          }
          if (op === 'delete') {
            throw new RedTeamSecurityError('MUTATION_VIA_ATOMIC_ERP_ONLY', 'customer_credit_accounts cannot be deleted via operational commit.', 403);
          }
        } else if (table === 'pos_shifts') {
          const touchesProtected = Object.keys(data).some((k) => MYSQL_PROTECTED_SHIFT_FIELDS.has(k));
          if ((op === 'delete' || touchesProtected) && !isManagerOrAdmin(session.role) && session.role !== 'accountant') {
            throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Role "${session.role}" cannot mutate protected pos_shifts fields.`, 403);
          }
        } else if (session.role === 'auditor') {
          throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Auditor role is read-only and cannot mutate "${table}".`, 403);
        }

        if (op === 'delete' && MYSQL_IMMUTABLE_OP_DELETE_TABLES.has(table)) {
          throw new RedTeamSecurityError(
            'MUTATION_VIA_ATOMIC_ERP_ONLY',
            `Authoritative ledger record "${table}/${docId}" cannot be deleted via operational commit.`,
            403
          );
        }

        // Branch isolation on incoming payload
        const incomingBranches = [
          data.locationId, data.fromLocationId, data.toLocationId,
          data.branchId, data.originLocationId, data.returningLocationId,
        ].map((v) => String(v || '').trim()).filter(Boolean);
        for (const bId of incomingBranches) {
          if (!userHasBranchAccess(session, bId)) {
            throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `User cannot mutate "${table}/${docId}" for branch "${bId}".`, 403);
          }
        }

        const [existingRows]: any = await conn.query(
          `SELECT * FROM \`${table}\` WHERE \`${pkCol}\` = ? LIMIT 1 FOR UPDATE`,
          [docId]
        );
        const existing = existingRows?.[0] ? parseRowJsonFields(existingRows[0]) : null;
        if (existing) {
          const existingBranch = String(existing.locationId || existing.fromLocationId || existing.branchId || '').trim();
          if (existingBranch && !userHasBranchAccess(session, existingBranch)) {
            throw new RedTeamSecurityError('BRANCH_SCOPE_DENIED', `Existing record "${table}/${docId}" belongs to branch "${existingBranch}".`, 403);
          }
          if (table === 'pos_shifts' && !isManagerOrAdmin(session.role) && existing.cashierId && String(existing.cashierId) !== session.staffId) {
            throw new RedTeamSecurityError('RBAC_FORBIDDEN', `Cannot modify another cashier's shift "${docId}".`, 403);
          }
          if (op === 'set') {
            if (table === 'customer_credit_accounts') {
              const changed = Object.keys(data).find(
                (k) => MYSQL_PROTECTED_CREDIT_ACC_FIELDS.has(k) && JSON.stringify(data[k] ?? null) !== JSON.stringify(existing[k] ?? null)
              );
              if (changed) {
                throw new RedTeamSecurityError('MUTATION_VIA_ATOMIC_ERP_ONLY', `Cannot overwrite credit account field "${changed}" via operational commit.`, 403);
              }
            }
            if (table === 'sales') {
              const changed = Object.keys(data).find(
                (k) => MYSQL_PROTECTED_SALE_FIELDS.has(k) && JSON.stringify(data[k] ?? null) !== JSON.stringify(existing[k] ?? null)
              );
              if (changed) {
                throw new RedTeamSecurityError('MUTATION_VIA_ATOMIC_ERP_ONLY', `Cannot overwrite committed sale field "${changed}" via operational commit.`, 403);
              }
            }
            if (table === 'returns') {
              const changed = Object.keys(data).find(
                (k) => MYSQL_PROTECTED_RETURN_FIELDS.has(k) && JSON.stringify(data[k] ?? null) !== JSON.stringify(existing[k] ?? null)
              );
              if (changed) {
                throw new RedTeamSecurityError('MUTATION_VIA_ATOMIC_ERP_ONLY', `Cannot overwrite committed return field "${changed}" via operational commit.`, 403);
              }
            }
            if (table === 'cheques') {
              const changed = [
                'status', 'amount', 'type', 'locationId', 'partyId', 'chequeNumber',
                'partyAccountDeltaApplied', 'endorsedSupplierDeltaApplied', 'bankBalanceApplied',
                'accountingState', 'isThirdPartyEndorsed', 'endorsedToSupplierId', 'endorsedAccountingState',
              ].find(
                (k) => data[k] !== undefined && JSON.stringify(data[k] ?? null) !== JSON.stringify(existing[k] ?? null)
              );
              if (changed) {
                throw new RedTeamSecurityError('MUTATION_VIA_ATOMIC_ERP_ONLY', `Cheque field "${changed}" must be changed via /api/erp/cheques/*.`, 403);
              }
            }
            if (table === 'fiscal_periods') {
              const prevStatus = String(existing.status || '').toLowerCase();
              const nextStatus = data.status !== undefined ? String(data.status).toLowerCase() : prevStatus;
              if (prevStatus === 'closed' && nextStatus !== 'closed') {
                throw new RedTeamSecurityError('FISCAL_PERIOD_REOPEN_FORBIDDEN', `Closed fiscal period "${docId}" cannot be reopened.`, 403);
              }
              if (nextStatus === 'closed' && prevStatus !== 'closed') {
                throw new RedTeamSecurityError('MUTATION_VIA_ATOMIC_ERP_ONLY', 'Close fiscal periods via /api/erp/accounting/close-period.', 403);
              }
            }
          }
        }

        if (op === 'delete') {
          await conn.query(`DELETE FROM \`${table}\` WHERE \`${pkCol}\` = ?`, [docId]);
        } else {
          const colSet = await getCachedCols(table);
          const rowPayload: Record<string, any> = { ...data, [pkCol]: docId };
          if (table === 'bank_accounts') {
            const rawBal = data.currentBalance ?? data.balance ?? existing?.currentBalance ?? existing?.balance;
            if (rawBal !== undefined && Number.isFinite(Number(rawBal))) {
              const syncedBal = roundMoney(Number(rawBal));
              rowPayload.currentBalance = syncedBal;
              rowPayload.balance = syncedBal;
            }
            if (!rowPayload.accountName && rowPayload.bankName) {
              rowPayload.accountName = `${rowPayload.bankName}${rowPayload.accountType ? ` (${rowPayload.accountType})` : ''}`;
            }
          }
          if (table === 'cheques') {
            if (data.reminderConfig !== undefined) {
              rowPayload.reminderConfigJson = data.reminderConfig
                ? typeof data.reminderConfig === 'string'
                  ? data.reminderConfig
                  : JSON.stringify(data.reminderConfig)
                : null;
              delete rowPayload.reminderConfig;
            }
            if (data.attachments !== undefined) {
              rowPayload.attachmentsJson = data.attachments
                ? typeof data.attachments === 'string'
                  ? data.attachments
                  : JSON.stringify(data.attachments)
                : null;
              delete rowPayload.attachments;
            }
          }
          // Normalize booleans for MySQL TINYINT columns safely
          for (const [k, v] of Object.entries(rowPayload)) {
            if (typeof v === 'boolean') rowPayload[k] = v ? 1 : 0;
          }
          await upsertMysqlFiltered(conn, table, colSet, rowPayload, Boolean(existing), pkCol);
        }
        appliedTargets.push(`${table}:${op}:${docId}`);
      }

      const audit = await insertAuditEventSql(
        conn,
        buildImmutableAuditEvent({
          actorId: session.staffId,
          actorName: session.name || session.username,
          actorRole: session.role,
          branchId: session.role === 'super_admin' ? 'all' : session.assignedLocationId || 'all',
          action: 'MYSQL_OPERATIONAL_BATCH_COMMITTED',
          targetEntity: 'operational_batch',
          targetId: appliedTargets[0] || idempotencyKey,
          newValue: { count: appliedTargets.length, targets: appliedTargets.slice(0, 20) },
          reason: String(req.body?.auditNote || 'Authoritative MySQL operational batch commit').slice(0, 200),
        })
      );
      return { docId: appliedTargets[0] || idempotencyKey, extra: { appliedCount: appliedTargets.length, auditEventId: audit.id } };
    });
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
  function parseScopedQueryParams(
    req: express.Request,
    liveUser: { role: string; assignedLocationId: string; isDummyAdmin?: boolean }
  ) {
    const body = req.body || {};
    const assigned = typeof liveUser.assignedLocationId === 'string' ? liveUser.assignedLocationId.trim() : '';
    const isGlobalReader =
      liveUser.role === 'super_admin' ||
      (liveUser.isDummyAdmin === true && assigned === 'all') ||
      (['accountant', 'auditor', 'wholesale_manager', 'inventory_manager'].includes(liveUser.role) &&
        assigned === 'all');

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
      liveUser: { id: string; username: string; name: string; role: string; assignedLocationId: string; sessionVersion: number; isDummyAdmin?: boolean };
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
        if (res.statusCode >= 400) return res.json(payload);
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
      if (res.statusCode >= 400) return res.json(payload);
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

  function parseRowJsonFields(row: any): Record<string, any> {
    const copy = { ...row };
    for (const k of Object.keys(copy)) {
      if (typeof copy[k] === 'string' && (copy[k].startsWith('{') || copy[k].startsWith('['))) {
        try { copy[k] = JSON.parse(copy[k]); } catch {}
      }
    }
    if ('reminderConfigJson' in copy) {
      copy.reminderConfig = copy.reminderConfigJson ?? null;
    }
    if ('attachmentsJson' in copy) {
      copy.attachments = Array.isArray(copy.attachmentsJson) ? copy.attachmentsJson : [];
    }
    if ('isOwnCheque' in copy && copy.isOwnCheque !== null && copy.isOwnCheque !== undefined) {
      copy.isOwnCheque = Boolean(Number(copy.isOwnCheque));
    }
    if ('isArchived' in copy && copy.isArchived !== null && copy.isArchived !== undefined) {
      copy.isArchived = Boolean(Number(copy.isArchived));
    }
    return copy;
  }

  function toFiniteNum(val: unknown, fallback = 0): number {
    if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
    if (val === null || val === undefined || val === '') return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }

  function coerceNumericFields(row: Record<string, any>, fields: string[]): Record<string, any> {
    const out: Record<string, any> = { ...row };
    for (const f of fields) {
      if (out[f] !== undefined && out[f] !== null && out[f] !== '') {
        const n = Number(out[f]);
        if (Number.isFinite(n)) out[f] = n;
      }
    }
    return out;
  }

  async function queryMysqlPaged(
    conn: mysql.Connection,
    table: string,
    opts: {
      columns?: string;
      whereSql?: string;
      params?: any[];
      orderBySql?: string;
      limit: number;
      offset: number;
    }
  ): Promise<{ rows: Record<string, any>[]; total: number; limit: number; offset: number; hasMore: boolean }> {
    const safeLimit = Math.min(Math.max(1, Math.trunc(opts.limit)), 200);
    const safeOffset = Math.max(0, Math.trunc(opts.offset));
    const whereClause = opts.whereSql ? ` WHERE ${opts.whereSql}` : '';
    const whereParams = opts.params || [];
    const cols = opts.columns || '*';
    const orderClause = opts.orderBySql ? ` ORDER BY ${opts.orderBySql}` : '';
    try {
      const [countRows]: any = await conn.query(
        `SELECT COUNT(*) AS cnt FROM \`${table}\`${whereClause}`,
        whereParams
      );
      const total = Number(countRows?.[0]?.cnt ?? 0);
      if (total === 0 || safeOffset >= total) {
        return { rows: [], total, limit: safeLimit, offset: safeOffset, hasMore: false };
      }
      const [dataRows]: any = await conn.query(
        `SELECT ${cols} FROM \`${table}\`${whereClause}${orderClause} LIMIT ? OFFSET ?`,
        [...whereParams, safeLimit, safeOffset]
      );
      const rows = Array.isArray(dataRows) ? dataRows.map(parseRowJsonFields) : [];
      return { rows, total, limit: safeLimit, offset: safeOffset, hasMore: safeOffset + rows.length < total };
    } catch (err: any) {
      if (err?.code === 'ER_NO_SUCH_TABLE') {
        throw new RedTeamSecurityError(
          'SCHEMA_TABLE_MISSING',
          `SCHEMA_TABLE_MISSING: Required table "${table}" does not exist. Failing closed instead of returning empty data.`,
          503
        );
      }
      throw err;
    }
  }

  async function queryMysqlByIds(
    conn: mysql.Connection,
    table: string,
    idColumn: string,
    ids: string[]
  ): Promise<Record<string, any>[]> {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) return [];
    const results: Record<string, any>[] = [];
    const CHUNK_SIZE = 500;
    try {
      for (let i = 0; i < unique.length; i += CHUNK_SIZE) {
        const chunk = unique.slice(i, i + CHUNK_SIZE);
        const placeholders = chunk.map(() => '?').join(', ');
        const [rows]: any = await conn.query(
          `SELECT * FROM \`${table}\` WHERE \`${idColumn}\` IN (${placeholders})`,
          chunk
        );
        if (Array.isArray(rows)) {
          for (const r of rows) results.push(parseRowJsonFields(r));
        }
      }
      return results;
    } catch (err: any) {
      if (err?.code === 'ER_NO_SUCH_TABLE') {
        throw new RedTeamSecurityError(
          'SCHEMA_TABLE_MISSING',
          `SCHEMA_TABLE_MISSING: Required table "${table}" does not exist. Failing closed instead of returning empty data.`,
          503
        );
      }
      throw err;
    }
  }

  async function queryFirestoreFiltered(
    fsDb: FirestoreAdminLike,
    collectionName: string,
    filters: Array<{ field: string; op: string; value: any }>,
    opts?: { maxDocs?: number }
  ): Promise<Record<string, any>[]> {
    let ref: any = fsDb.collection(collectionName);
    let pushedAll = true;
    for (const f of filters) {
      if (typeof ref.where === 'function') {
        const nextRef = ref.where(f.field, f.op, f.value);
        if (nextRef && typeof nextRef.get === 'function') {
          ref = nextRef;
          continue;
        }
      }
      pushedAll = false;
    }
    if (opts?.maxDocs && pushedAll && typeof ref.limit === 'function') {
      const limited = ref.limit(opts.maxDocs);
      if (limited && typeof limited.get === 'function') ref = limited;
    }
    const snap = await ref.get();
    return Array.isArray(snap?.docs)
      ? snap.docs.map((d: any) => ({ id: d.id, ...(d.data() || {}) }))
      : [];
  }

  function escapeLikePattern(raw: string): string {
    return raw.replace(/[\\%_]/g, (m) => `\\${m}`);
  }

  app.post('/api/erp/query/sales', apiRateLimiter, async (req, res) => {
    const allowed = [
      'super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'auditor', 'wholesale_manager',
    ];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, liveUser, scope }) => {
      if ('error' in scope) return {};
      let paged: { rows: Record<string, any>[]; total: number; limit: number; offset: number; hasMore: boolean };
      if (conn) {
        const whereParts: string[] = [];
        const params: any[] = [];
        if (scope.effectiveBranch) { whereParts.push('`locationId` = ?'); params.push(scope.effectiveBranch); }
        if (scope.fromDate) { whereParts.push('LEFT(`date`, 10) >= ?'); params.push(scope.fromDate); }
        if (scope.toDate) { whereParts.push('LEFT(`date`, 10) <= ?'); params.push(scope.toDate); }
        paged = await queryMysqlPaged(conn, 'sales', {
          whereSql: whereParts.join(' AND '),
          params,
          orderBySql: '`date` DESC, `id` DESC',
          limit: scope.limit,
          offset: scope.offset,
        });
      } else if (fsDb) {
        const filters = scope.effectiveBranch ? [{ field: 'locationId', op: '==', value: scope.effectiveBranch }] : [];
        const raw = await queryFirestoreFiltered(fsDb, 'sales', filters, {
          maxDocs: !scope.fromDate && !scope.toDate ? scope.offset + scope.limit : undefined,
        });
        const branchFiltered = raw.filter((s) => !scope.effectiveBranch || s.locationId === scope.effectiveBranch);
        paged = applyDateAndPagination(branchFiltered, ['date', 'createdAt', 'timestamp'], scope.fromDate, scope.toDate, scope.limit, scope.offset);
      } else {
        paged = { rows: [], total: 0, limit: scope.limit, offset: scope.offset, hasMore: false };
      }
      const hideMargin = liveUser.role === 'cashier' || liveUser.role === 'staff';
      const SALE_NUM_FIELDS = [
        'subtotal', 'discountTotal', 'taxTotal', 'grandTotal', 'paidAmount', 'balanceDue',
        'changeGiven', 'costPriceTotal', 'grossProfit', 'loyaltyPointsEarned',
        'loyaltyPointsRedeemed', 'loyaltyDiscountAmount', 'additionalDiscountAmount',
      ];
      const projected = paged.rows.map((s) => {
        const normalized = coerceNumericFields(s, SALE_NUM_FIELDS);
        if (!hideMargin) return normalized;
        const { costPriceTotal: _c, grossProfit: _g, ...safeSale } = normalized;
        return safeSale;
      });
      return { ...paged, rows: projected, branchFilter: scope.effectiveBranch || 'all' };
    });
  });

  app.post('/api/erp/query/ledger', apiRateLimiter, async (req, res) => {
    const allowed = ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, scope }) => {
      if ('error' in scope) return {};
      let pagedEntries: { rows: Record<string, any>[]; total: number; limit: number; offset: number; hasMore: boolean };
      let scopedLines: Record<string, any>[] = [];

      if (conn) {
        const whereParts: string[] = [];
        const params: any[] = [];
        if (scope.effectiveBranch) { whereParts.push('`locationId` = ?'); params.push(scope.effectiveBranch); }
        if (scope.fromDate) { whereParts.push('LEFT(`postingDate`, 10) >= ?'); params.push(scope.fromDate); }
        if (scope.toDate) { whereParts.push('LEFT(`postingDate`, 10) <= ?'); params.push(scope.toDate); }
        pagedEntries = await queryMysqlPaged(conn, 'journal_entries', {
          whereSql: whereParts.join(' AND '),
          params,
          orderBySql: '`postingDate` DESC, `id` DESC',
          limit: scope.limit,
          offset: scope.offset,
        });
        scopedLines = await queryMysqlByIds(conn, 'journal_lines', 'journalEntryId', pagedEntries.rows.map((e) => String(e.id)));
      } else if (fsDb) {
        const filters = scope.effectiveBranch ? [{ field: 'locationId', op: '==', value: scope.effectiveBranch }] : [];
        const rawEntries = await queryFirestoreFiltered(fsDb, 'journalEntries', filters);
        const scopedEntries = rawEntries.filter((je) => !scope.effectiveBranch || je.locationId === scope.effectiveBranch);
        pagedEntries = applyDateAndPagination(scopedEntries, ['postingDate', 'entryDate', 'postedAt'], scope.fromDate, scope.toDate, scope.limit, scope.offset);
        const entryIds = pagedEntries.rows.map((e) => String(e.id));
        if (entryIds.length > 0) {
          const idSet = new Set(entryIds);
          const chunks: string[][] = [];
          for (let i = 0; i < entryIds.length; i += 30) chunks.push(entryIds.slice(i, i + 30));
          const lineBatches = await Promise.all(
            chunks.map((chunk) => queryFirestoreFiltered(fsDb, 'journalLines', [{ field: 'journalEntryId', op: 'in', value: chunk }]))
          );
          scopedLines = lineBatches.flat().filter((l) => idSet.has(String(l.journalEntryId)));
        }
      } else {
        pagedEntries = { rows: [], total: 0, limit: scope.limit, offset: scope.offset, hasMore: false };
      }
      const entriesOut = pagedEntries.rows.map((e) => coerceNumericFields(e, ['totalDebit', 'totalCredit']));
      const linesOut = scopedLines.map((l) => coerceNumericFields(l, ['debit', 'credit']));
      return { ...pagedEntries, rows: entriesOut, journalEntries: entriesOut, journalLines: linesOut, branchFilter: scope.effectiveBranch || 'all' };
    });
  });

  app.post('/api/erp/query/cash-treasury', apiRateLimiter, async (req, res) => {
    const allowed = ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor', 'cashier'];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, liveUser, scope }) => {
      if ('error' in scope) return {};
      let paged: { rows: Record<string, any>[]; total: number; limit: number; offset: number; hasMore: boolean };
      let bankAccounts: Record<string, any>[] = [];
      const canReadBanks = ['super_admin', 'accountant', 'auditor', 'branch_admin', 'store_manager'].includes(liveUser.role);

      if (conn) {
        const whereParts: string[] = [];
        const params: any[] = [];
        if (scope.effectiveBranch) { whereParts.push('`locationId` = ?'); params.push(scope.effectiveBranch); }
        if (scope.fromDate) { whereParts.push('LEFT(`date`, 10) >= ?'); params.push(scope.fromDate); }
        if (scope.toDate) { whereParts.push('LEFT(`date`, 10) <= ?'); params.push(scope.toDate); }
        paged = await queryMysqlPaged(conn, 'cash_transactions', {
          whereSql: whereParts.join(' AND '),
          params,
          orderBySql: '`date` DESC, `id` DESC',
          limit: scope.limit,
          offset: scope.offset,
        });
        if (canReadBanks) {
          const bankPage = await queryMysqlPaged(conn, 'bank_accounts', {
            whereSql: scope.effectiveBranch ? '(`locationId` = ? OR `locationId` = ?)' : '',
            params: scope.effectiveBranch ? [scope.effectiveBranch, 'all'] : [],
            orderBySql: '`id` ASC',
            limit: 200,
            offset: 0,
          });
          bankAccounts = bankPage.rows
            .filter((b) => !scope.effectiveBranch || b.locationId === scope.effectiveBranch || b.locationId === 'all')
            .map((b) => {
              const resolvedBalance = toFiniteNum(b.currentBalance ?? b.balance, 0);
              return {
                id: b.id,
                bankName: b.bankName,
                accountName: b.accountName,
                accountNumberMasked: typeof b.accountNumber === 'string' && b.accountNumber.length > 4 ? `****${b.accountNumber.slice(-4)}` : '****',
                accountType: b.accountType || 'Current Account',
                branch: b.branch || '',
                currency: b.currency || 'USD',
                balance: resolvedBalance,
                currentBalance: resolvedBalance,
                locationId: b.locationId,
              };
            });
        }
      } else if (fsDb) {
        const filters = scope.effectiveBranch ? [{ field: 'locationId', op: '==', value: scope.effectiveBranch }] : [];
        const rawCash = await queryFirestoreFiltered(fsDb, 'cashTransactions', filters);
        const scopedCash = rawCash.filter((c) => !scope.effectiveBranch || c.locationId === scope.effectiveBranch);
        paged = applyDateAndPagination(scopedCash, ['date', 'timestamp'], scope.fromDate, scope.toDate, scope.limit, scope.offset);
        if (canReadBanks) {
          const rawBanks = await queryFirestoreFiltered(fsDb, 'bankAccounts', []);
          bankAccounts = rawBanks
            .filter((b) => !scope.effectiveBranch || b.locationId === scope.effectiveBranch || b.locationId === 'all')
            .map((b) => {
              const resolvedBalance = toFiniteNum(b.currentBalance ?? b.balance, 0);
              return {
                id: b.id,
                bankName: b.bankName,
                accountName: b.accountName,
                accountNumberMasked: typeof b.accountNumber === 'string' && b.accountNumber.length > 4 ? `****${b.accountNumber.slice(-4)}` : '****',
                accountType: b.accountType || 'Current Account',
                branch: b.branch || '',
                currency: b.currency || 'USD',
                balance: resolvedBalance,
                currentBalance: resolvedBalance,
                locationId: b.locationId,
              };
            });
        }
      } else {
        paged = { rows: [], total: 0, limit: scope.limit, offset: scope.offset, hasMore: false };
      }

      const cashOut = paged.rows.map((ct) => coerceNumericFields(ct, ['amount']));
      return { ...paged, rows: cashOut, cashTransactions: cashOut, bankAccounts, branchFilter: scope.effectiveBranch || 'all' };
    });
  });

  app.post('/api/erp/query/customers', apiRateLimiter, async (req, res) => {
    const allowed = [
      'super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'auditor', 'wholesale_manager',
    ];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, liveUser, scope }) => {
      if ('error' in scope) return {};
      let paged: { rows: Record<string, any>[]; total: number; limit: number; offset: number; hasMore: boolean };
      const creditMap = new Map<string, Record<string, any>>();

      if (conn) {
        const whereParts: string[] = [];
        const params: any[] = [];
        if (scope.search) {
          const like = `%${escapeLikePattern(scope.search)}%`;
          whereParts.push('(LOWER(`name`) LIKE ? OR LOWER(`phone`) LIKE ? OR LOWER(`id`) LIKE ?)');
          params.push(like, like, like);
        }
        paged = await queryMysqlPaged(conn, 'customers', {
          whereSql: whereParts.join(' AND '),
          params,
          orderBySql: '`id` ASC',
          limit: scope.limit,
          offset: scope.offset,
        });
        const custIds = paged.rows.map((c) => String(c.id));
        const creditRows = await queryMysqlByIds(conn, 'customer_credit_accounts', 'customerId', custIds);
        for (const cr of creditRows) creditMap.set(String(cr.customerId || cr.id), cr);
        // Fetch chronological customer credit ledger transactions for Customer Statement parity
        var rawCreditTxs: Record<string, any>[] = [];
        try {
          if (custIds.length > 0) {
            rawCreditTxs = await queryMysqlByIds(conn, 'customer_credit_txs', 'customerId', custIds);
          } else {
            const txPage = await queryMysqlPaged(conn, 'customer_credit_txs', {
              whereSql: scope.effectiveBranch ? '`locationId` = ?' : '',
              params: scope.effectiveBranch ? [scope.effectiveBranch] : [],
              orderBySql: '`date` DESC, `id` DESC',
              limit: 200,
              offset: 0,
            });
            rawCreditTxs = txPage.rows;
          }
        } catch (err: any) {
          if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'SCHEMA_TABLE_MISSING') throw err;
          rawCreditTxs = [];
        }
      } else if (fsDb) {
        const rawCust = await queryFirestoreFiltered(fsDb, 'customers', []);
        const filtered = rawCust.filter((c) => {
          if (scope.search) {
            const hay = `${c.name || ''} ${c.phone || ''} ${c.id || ''}`.toLowerCase();
            if (!hay.includes(scope.search)) return false;
          }
          return true;
        });
        paged = applyDateAndPagination(filtered, ['createdAt'], '', '', scope.limit, scope.offset);
        const custIds = paged.rows.map((c) => String(c.id));
        var rawCreditTxs: Record<string, any>[] = [];
        if (custIds.length > 0) {
          const chunks: string[][] = [];
          for (let i = 0; i < custIds.length; i += 30) chunks.push(custIds.slice(i, i + 30));
          const [creditBatches, txBatches] = await Promise.all([
            Promise.all(
              chunks.map((chunk) => queryFirestoreFiltered(fsDb, 'customerCreditAccounts', [{ field: 'customerId', op: 'in', value: chunk }]))
            ),
            Promise.all(
              chunks.map((chunk) =>
                queryFirestoreFiltered(fsDb, 'customerCreditTxs', [{ field: 'customerId', op: 'in', value: chunk }]).catch(() => [])
              )
            ),
          ]);
          for (const cr of creditBatches.flat()) creditMap.set(String(cr.customerId || cr.id), cr);
          rawCreditTxs = txBatches.flat();
        }
      } else {
        var rawCreditTxs: Record<string, any>[] = [];
        paged = { rows: [], total: 0, limit: scope.limit, offset: scope.offset, hasMore: false };
      }

      const restrictPii = liveUser.role === 'cashier' || liveUser.role === 'staff';
      const scopedRows = paged.rows.filter((c) => {
        if (!scope.effectiveBranch) return true;
        // Customers assigned to another branch must not expose PII or financial data cross-branch
        if (c.locationId && String(c.locationId).trim() !== '' && String(c.locationId).trim() !== scope.effectiveBranch) {
          return false;
        }
        return true;
      });
      const projected = scopedRows.map((c) => {
        const cr = creditMap.get(String(c.id));
        const sameBranchOrShared =
          !scope.effectiveBranch ||
          !c.locationId ||
          String(c.locationId).trim() === scope.effectiveBranch;
        return {
          id: c.id,
          name: c.name || '',
          phone: c.phone || '',
          ...(c.city ? { city: c.city } : {}),
          ...(restrictPii
            ? {}
            : {
                email: c.email || '',
                address: c.address || '',
                taxId: c.taxId || '',
                notes: c.notes || '',
                totalPurchases: toFiniteNum(c.totalPurchases, 0),
                totalPaid: toFiniteNum(c.totalPaid, 0),
              }),
          loyaltyPoints: toFiniteNum(c.loyaltyPoints, 0),
          loyaltyTier: c.loyaltyTier || 'Bronze Weaver',
          ...(sameBranchOrShared
            ? {
                creditLimit: toFiniteNum(cr?.creditLimit ?? c.creditLimit, 0),
                outstandingBalance: toFiniteNum(cr?.outstandingBalance ?? c.outstandingBalance, 0),
              }
            : {}),
        };
      });
      const creditAccounts = scopedRows
        .map((c) => {
          const cr = creditMap.get(String(c.id));
          if (!cr) return null;
          const sameBranchOrShared =
            !scope.effectiveBranch ||
            !c.locationId ||
            String(c.locationId).trim() === scope.effectiveBranch;
          if (!sameBranchOrShared) return null;
          if (restrictPii) {
            return {
              customerId: cr.customerId || c.id,
              customerName: cr.customerName || c.name || '',
              customerPhone: cr.customerPhone || c.phone || '',
              creditLimit: toFiniteNum(cr.creditLimit, 0),
              outstandingBalance: toFiniteNum(cr.outstandingBalance, 0),
              isBlocked: Boolean(cr.isBlocked),
            };
          }
          return {
            ...coerceNumericFields(cr, [
              'creditLimit', 'creditPeriodDays', 'totalCreditSales',
              'totalPaymentsReceived', 'outstandingBalance', 'lastPaymentAmount',
            ]),
            isBlocked: Boolean(cr.isBlocked),
          };
        })
        .filter(Boolean);
      const allowedCustomerIdSet = new Set(scopedRows.map((c) => String(c.id)));
      const customerCreditTxs = (rawCreditTxs || [])
        .filter((tx) => {
          if (!tx || !allowedCustomerIdSet.has(String(tx.customerId || ''))) return false;
          if (scope.effectiveBranch && tx.locationId && String(tx.locationId).trim() !== scope.effectiveBranch) {
            return false;
          }
          const rawDate = String(tx.date || tx.createdAt || '').slice(0, 10);
          if (scope.fromDate && rawDate && rawDate < scope.fromDate) return false;
          if (scope.toDate && rawDate && rawDate > scope.toDate) return false;
          return true;
        })
        .map((tx) => coerceNumericFields(tx, ['amount', 'balanceAfter']));
      return {
        ...paged,
        rows: projected,
        creditAccounts,
        customerCreditTxs,
        total: scope.effectiveBranch ? Math.min(paged.total, scopedRows.length < paged.rows.length ? projected.length : paged.total) : paged.total,
      };
    });
  });

  app.post('/api/erp/query/suppliers', apiRateLimiter, async (req, res) => {
    const allowed = ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'accountant', 'auditor'];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, scope }) => {
      if ('error' in scope) return {};
      let pagedSuppliers: { rows: Record<string, any>[]; total: number; limit: number; offset: number; hasMore: boolean };
      let pagedInv: { rows: Record<string, any>[]; total: number; limit: number; offset: number; hasMore: boolean };
      let scopedTxs: Record<string, any>[] = [];
      let inwardPosOut: Record<string, any>[] = [];
      let grnsOut: Record<string, any>[] = [];

      const safeSupplierOptionalMysql = async (table: string, whereSql: string, params: any[], orderBySql: string) => {
        if (!conn) return [];
        try {
          const res = await queryMysqlPaged(conn, table, { whereSql, params, orderBySql, limit: scope.limit, offset: 0 });
          return res.rows;
        } catch (err: any) {
          if (err?.code === 'ER_NO_SUCH_TABLE' || err?.code === 'ER_BAD_FIELD_ERROR' || err?.code === 'SCHEMA_TABLE_MISSING') {
            return [];
          }
          throw err;
        }
      };

      if (conn) {
        const supWhere: string[] = [];
        const supParams: any[] = [];
        if (scope.effectiveBranch) { supWhere.push('`locationId` = ?'); supParams.push(scope.effectiveBranch); }
        if (scope.search) {
          const like = `%${escapeLikePattern(scope.search)}%`;
          supWhere.push('(LOWER(`name`) LIKE ? OR LOWER(`companyName`) LIKE ? OR LOWER(`id`) LIKE ?)');
          supParams.push(like, like, like);
        }
        const invWhere: string[] = [];
        const invParams: any[] = [];
        if (scope.effectiveBranch) { invWhere.push('`locationId` = ?'); invParams.push(scope.effectiveBranch); }
        if (scope.fromDate) { invWhere.push('LEFT(`invoiceDate`, 10) >= ?'); invParams.push(scope.fromDate); }
        if (scope.toDate) { invWhere.push('LEFT(`invoiceDate`, 10) <= ?'); invParams.push(scope.toDate); }
        const txWhere: string[] = [];
        const txParams: any[] = [];
        if (scope.effectiveBranch) { txWhere.push('`locationId` = ?'); txParams.push(scope.effectiveBranch); }
        if (scope.fromDate) { txWhere.push('LEFT(`date`, 10) >= ?'); txParams.push(scope.fromDate); }
        if (scope.toDate) { txWhere.push('LEFT(`date`, 10) <= ?'); txParams.push(scope.toDate); }
        const locOnlyWhere = scope.effectiveBranch ? '`locationId` = ?' : '';
        const locOnlyParams = scope.effectiveBranch ? [scope.effectiveBranch] : [];

        const [supRes, invRes, txRes, ipoRows, grnRows] = await Promise.all([
          queryMysqlPaged(conn, 'suppliers', { whereSql: supWhere.join(' AND '), params: supParams, orderBySql: '`id` ASC', limit: scope.limit, offset: scope.offset }),
          queryMysqlPaged(conn, 'supplier_invoices', { whereSql: invWhere.join(' AND '), params: invParams, orderBySql: '`invoiceDate` DESC, `id` DESC', limit: scope.limit, offset: scope.offset }),
          queryMysqlPaged(conn, 'supplier_transactions', { whereSql: txWhere.join(' AND '), params: txParams, orderBySql: '`date` DESC, `id` DESC', limit: scope.limit, offset: 0 }),
          safeSupplierOptionalMysql('inward_purchase_orders', locOnlyWhere, locOnlyParams, '`orderDate` DESC, `id` DESC'),
          safeSupplierOptionalMysql('goods_received_notes', locOnlyWhere, locOnlyParams, '`receivedDate` DESC, `id` DESC'),
        ]);
        pagedSuppliers = supRes;
        pagedInv = invRes;
        scopedTxs = txRes.rows;
        inwardPosOut = ipoRows;
        grnsOut = grnRows;
      } else if (fsDb) {
        const branchFilters = scope.effectiveBranch ? [{ field: 'locationId', op: '==', value: scope.effectiveBranch }] : [];
        const [rawSuppliers, rawInvoices, rawTxs, rawIpos, rawGrns] = await Promise.all([
          queryFirestoreFiltered(fsDb, 'suppliers', branchFilters),
          queryFirestoreFiltered(fsDb, 'supplierInvoices', branchFilters),
          queryFirestoreFiltered(fsDb, 'supplierTransactions', branchFilters),
          queryFirestoreFiltered(fsDb, 'inwardPurchaseOrders', branchFilters).catch(() => []),
          queryFirestoreFiltered(fsDb, 'goodsReceivedNotes', branchFilters).catch(() => []),
        ]);
        const scopedSuppliers = rawSuppliers.filter((s) => {
          if (scope.effectiveBranch && s.locationId !== scope.effectiveBranch) return false;
          if (scope.search) {
            const hay = `${s.name || ''} ${s.companyName || ''} ${s.id || ''}`.toLowerCase();
            if (!hay.includes(scope.search)) return false;
          }
          return true;
        });
        pagedSuppliers = applyDateAndPagination(scopedSuppliers, [], '', '', scope.limit, scope.offset);
        const scopedInvoices = rawInvoices.filter((inv) => !scope.effectiveBranch || inv.locationId === scope.effectiveBranch);
        pagedInv = applyDateAndPagination(scopedInvoices, ['invoiceDate', 'createdAt'], scope.fromDate, scope.toDate, scope.limit, scope.offset);
        scopedTxs = applyDateAndPagination(
          rawTxs.filter((tx) => !scope.effectiveBranch || tx.locationId === scope.effectiveBranch),
          ['date', 'timestamp'],
          scope.fromDate,
          scope.toDate,
          scope.limit,
          0
        ).rows;
        inwardPosOut = applyDateAndPagination(
          rawIpos.filter((p) => !scope.effectiveBranch || p.locationId === scope.effectiveBranch),
          ['orderDate', 'createdAt'],
          scope.fromDate,
          scope.toDate,
          scope.limit,
          0
        ).rows;
        grnsOut = applyDateAndPagination(
          rawGrns.filter((g) => !scope.effectiveBranch || g.locationId === scope.effectiveBranch),
          ['receivedDate', 'createdAt'],
          scope.fromDate,
          scope.toDate,
          scope.limit,
          0
        ).rows;
      } else {
        pagedSuppliers = { rows: [], total: 0, limit: scope.limit, offset: scope.offset, hasMore: false };
        pagedInv = { rows: [], total: 0, limit: scope.limit, offset: scope.offset, hasMore: false };
      }

      const suppliersOut = pagedSuppliers.rows.map((s) =>
        coerceNumericFields(s, ['totalPurchases', 'paidAmount', 'outstandingPayable', 'paymentTermsDays'])
      );
      const invoicesOut = pagedInv.rows.map((inv) =>
        coerceNumericFields(inv, ['subtotal', 'taxTotal', 'grandTotal', 'paidAmount', 'balanceDue', 'matchVarianceAmount'])
      );
      const txsOut = scopedTxs.map((tx) => coerceNumericFields(tx, ['amount']));
      const normalizedIpos = inwardPosOut.map((po) =>
        coerceNumericFields(po, ['subtotal', 'discountAmount', 'taxAmount', 'shippingCost', 'grandTotal', 'amountPaid', 'balanceDue'])
      );
      const normalizedGrns = grnsOut.map((g) =>
        coerceNumericFields(g, ['totalOrderedQty', 'totalReceivedQty', 'totalAcceptedQty', 'totalRejectedQty', 'totalCostValue'])
      );
      return {
        ...pagedInv,
        rows: invoicesOut,
        suppliers: suppliersOut,
        totalSuppliers: pagedSuppliers.total,
        suppliersHasMore: pagedSuppliers.hasMore,
        supplierInvoices: invoicesOut,
        supplierTransactions: txsOut,
        inwardPurchaseOrders: normalizedIpos,
        goodsReceivedNotes: normalizedGrns,
        branchFilter: scope.effectiveBranch || 'all',
      };
    });
  });

  app.post('/api/erp/query/audit-events', apiRateLimiter, async (req, res) => {
    const allowed = ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, scope }) => {
      if ('error' in scope) return {};
      if (conn) {
        const whereParts: string[] = [];
        const params: any[] = [];
        if (scope.effectiveBranch) { whereParts.push('`branchId` = ?'); params.push(scope.effectiveBranch); }
        if (scope.fromDate) { whereParts.push('LEFT(`timestamp`, 10) >= ?'); params.push(scope.fromDate); }
        if (scope.toDate) { whereParts.push('LEFT(`timestamp`, 10) <= ?'); params.push(scope.toDate); }
        const paged = await queryMysqlPaged(conn, 'audit_events', { whereSql: whereParts.join(' AND '), params, orderBySql: '`timestamp` DESC, `id` DESC', limit: scope.limit, offset: scope.offset });
        return { ...paged, branchFilter: scope.effectiveBranch || 'all' };
      }
      if (fsDb) {
        const filters = scope.effectiveBranch ? [{ field: 'branchId', op: '==', value: scope.effectiveBranch }] : [];
        const rawEvents = await queryFirestoreFiltered(fsDb, 'auditEvents', filters);
        const scoped = rawEvents.filter((ev) => !scope.effectiveBranch || ev.branchId === scope.effectiveBranch);
        const paged = applyDateAndPagination(scoped, ['timestamp', 'createdAt'], scope.fromDate, scope.toDate, scope.limit, scope.offset);
        return { ...paged, branchFilter: scope.effectiveBranch || 'all' };
      }
      return { rows: [], total: 0, limit: scope.limit, offset: scope.offset, hasMore: false, branchFilter: scope.effectiveBranch || 'all' };
    });
  });

  app.post('/api/erp/query/stock', apiRateLimiter, async (req, res) => {
    const allowed = [
      'super_admin', 'branch_admin', 'store_manager', 'inventory_manager',
      'cashier', 'accountant', 'auditor', 'cutting_master', 'tailor_master',
    ];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, liveUser, scope }) => {
      if ('error' in scope) return {};
      const hideCosts = ['cashier', 'staff', 'cutting_master', 'tailor_master'].includes(liveUser.role);
      let balPage: { rows: Record<string, any>[]; total: number; limit: number; offset: number; hasMore: boolean };
      let movPage: { rows: Record<string, any>[]; total: number; limit: number; offset: number; hasMore: boolean };

      if (conn) {
        const balWhere = scope.effectiveBranch ? '`branchId` = ?' : '';
        const balParams = scope.effectiveBranch ? [scope.effectiveBranch] : [];
        const movWhereParts: string[] = [];
        const movParams: any[] = [];
        if (scope.effectiveBranch) { movWhereParts.push('`branchId` = ?'); movParams.push(scope.effectiveBranch); }
        if (scope.fromDate) { movWhereParts.push('LEFT(`timestamp`, 10) >= ?'); movParams.push(scope.fromDate); }
        if (scope.toDate) { movWhereParts.push('LEFT(`timestamp`, 10) <= ?'); movParams.push(scope.toDate); }
        [balPage, movPage] = await Promise.all([
          queryMysqlPaged(conn, 'stock_balances', { whereSql: balWhere, params: balParams, orderBySql: '`id` ASC', limit: scope.limit, offset: scope.offset }),
          queryMysqlPaged(conn, 'stock_movements', { whereSql: movWhereParts.join(' AND '), params: movParams, orderBySql: '`timestamp` DESC, `id` DESC', limit: scope.limit, offset: scope.offset }),
        ]);
      } else if (fsDb) {
        const filters = scope.effectiveBranch ? [{ field: 'branchId', op: '==', value: scope.effectiveBranch }] : [];
        const [rawBalances, rawMovements] = await Promise.all([
          queryFirestoreFiltered(fsDb, 'stockBalances', filters),
          queryFirestoreFiltered(fsDb, 'stockMovements', filters),
        ]);
        balPage = applyDateAndPagination(rawBalances.filter((b) => !scope.effectiveBranch || b.branchId === scope.effectiveBranch), [], '', '', scope.limit, scope.offset);
        movPage = applyDateAndPagination(rawMovements.filter((m) => !scope.effectiveBranch || m.branchId === scope.effectiveBranch), ['timestamp'], scope.fromDate, scope.toDate, scope.limit, scope.offset);
      } else {
        balPage = { rows: [], total: 0, limit: scope.limit, offset: scope.offset, hasMore: false };
        movPage = { rows: [], total: 0, limit: scope.limit, offset: scope.offset, hasMore: false };
      }

      const balancesOut = balPage.rows.map((b) => {
        const normalized = coerceNumericFields(b, ['onHandQty', 'reservedQty', 'inTransitQty', 'availableQty', 'avgUnitCost', 'totalValuation']);
        if (!hideCosts) return normalized;
        const { avgUnitCost: _a, totalValuation: _v, ...rest } = normalized;
        return rest;
      });
      const movementsOut = movPage.rows.map((m) => {
        const normalized = coerceNumericFields(m, ['deltaQty', 'balanceAfter', 'unitCostAtEvent', 'totalCostImpact']);
        if (!hideCosts) return normalized;
        const { unitCostAtEvent: _u, totalCostImpact: _t, ...rest } = normalized;
        return rest;
      });
      return {
        stockBalances: balancesOut,
        stockMovements: movementsOut,
        totalBalances: balPage.total,
        totalMovements: movPage.total,
        branchFilter: scope.effectiveBranch || 'all',
      };
    });
  });

  app.post('/api/erp/query/staff', apiRateLimiter, async (req, res) => {
    const allowed = ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, scope }) => {
      if ('error' in scope) return {};
      let paged: { rows: Record<string, any>[]; total: number; limit: number; offset: number; hasMore: boolean };
      if (conn) {
        const whereSql = scope.effectiveBranch ? '(`assignedLocationId` = ? OR `assignedLocationId` = ?)' : '';
        const params = scope.effectiveBranch ? [scope.effectiveBranch, 'all'] : [];
        paged = await queryMysqlPaged(conn, 'staff_users', {
          columns: '`id`, `name`, `username`, `role`, `assignedLocationId`, `active`, `sessionVersion`, `phone`, `email`, `customPermissions`',
          whereSql,
          params,
          orderBySql: '`id` ASC',
          limit: scope.limit,
          offset: scope.offset,
        });
      } else if (fsDb) {
        const rawStaff = await queryFirestoreFiltered(fsDb, 'staffUsers', []);
        const scoped = rawStaff.filter((u) => !scope.effectiveBranch || u.assignedLocationId === 'all' || u.assignedLocationId === scope.effectiveBranch);
        paged = applyDateAndPagination(scoped, [], '', '', scope.limit, scope.offset);
      } else {
        paged = { rows: [], total: 0, limit: scope.limit, offset: scope.offset, hasMore: false };
      }

      const projected = paged.rows.map((u) => {
        const customPerms =
          u.customPermissions && typeof u.customPermissions === 'object' && !Array.isArray(u.customPermissions)
            ? u.customPermissions
            : {};
        return {
          id: u.id,
          name: u.name,
          username: u.username,
          role: u.role,
          assignedLocationId: u.assignedLocationId ? String(u.assignedLocationId).trim() : u.role === 'super_admin' ? 'all' : '',
          active: u.active !== 0 && u.active !== false,
          sessionVersion: Number(u.sessionVersion ?? 1) || 1,
          phone: u.phone || '',
          email: u.email || '',
          customPermissions: customPerms,
          isDummyAdmin: Boolean(u.isDummyAdmin === true || u.isDummyAdmin === 1 || customPerms.isDummyAdmin === true),
        };
      });
      return { rows: projected, total: paged.total, limit: paged.limit, offset: paged.offset, hasMore: paged.hasMore };
    });
  });

  app.post('/api/erp/query/fabrics', apiRateLimiter, async (req, res) => {
    const allowed = [
      'super_admin', 'branch_admin', 'store_manager', 'inventory_manager',
      'cashier', 'accountant', 'auditor', 'wholesale_manager',
      'cutting_master', 'tailor_master', 'staff',
    ];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, liveUser, scope }) => {
      if ('error' in scope) return {};
      const hideSensitiveCatalog = ['cashier', 'staff', 'cutting_master', 'tailor_master'].includes(liveUser.role);
      let paged: { rows: Record<string, any>[]; total: number; limit: number; offset: number; hasMore: boolean };

      if (conn) {
        const whereParts: string[] = [];
        const params: any[] = [];
        if (scope.search) {
          const like = `%${escapeLikePattern(scope.search)}%`;
          whereParts.push('(LOWER(`name`) LIKE ? OR LOWER(`code`) LIKE ? OR LOWER(`barcode`) LIKE ?)');
          params.push(like, like, like);
        }
        paged = await queryMysqlPaged(conn, 'fabrics', {
          whereSql: whereParts.join(' AND '),
          params,
          orderBySql: '`id` ASC',
          limit: scope.limit,
          offset: scope.offset,
        });
      } else if (fsDb) {
        const raw = await queryFirestoreFiltered(fsDb, 'fabrics', []);
        const filtered = raw.filter((f) => {
          if (scope.search) {
            const hay = `${f.name || ''} ${f.code || ''} ${f.barcode || ''} ${f.id || ''}`.toLowerCase();
            if (!hay.includes(scope.search)) return false;
          }
          return true;
        });
        paged = applyDateAndPagination(filtered, [], '', '', scope.limit, scope.offset);
      } else {
        paged = { rows: [], total: 0, limit: scope.limit, offset: scope.offset, hasMore: false };
      }

      const projectStockMap = (stockObj: any): Record<string, number> => {
        if (!stockObj || typeof stockObj !== 'object') return {};
        if (!scope.effectiveBranch) return { ...stockObj };
        const val = stockObj[scope.effectiveBranch];
        return val !== undefined ? { [scope.effectiveBranch]: Number(val) } : {};
      };

      const projected = paged.rows.map((fab) => {
        const safeVariants = Array.isArray(fab.variants)
          ? fab.variants.map((v: any) => {
              if (!v || typeof v !== 'object') return v;
              const vCopy: Record<string, any> = {
                ...v,
                stockByLocation: projectStockMap(v.stockByLocation),
              };
              if (hideSensitiveCatalog) {
                delete vCopy.costPrice;
                delete vCopy.purchaseCost;
                delete vCopy.wholesalePrice;
                delete vCopy.supplierId;
                delete vCopy.supplierName;
                delete vCopy.purchaseBillRef;
                delete vCopy.marginPercent;
              }
              return vCopy;
            })
          : fab.variants;

        const safeBarcodeVariants = Array.isArray(fab.barcodePriceVariants)
          ? fab.barcodePriceVariants.map((bv: any) => {
              if (!bv || typeof bv !== 'object') return bv;
              const bvCopy: Record<string, any> = { ...bv };
              if (bvCopy.stockByLocation) bvCopy.stockByLocation = projectStockMap(bvCopy.stockByLocation);
              if (hideSensitiveCatalog) {
                delete bvCopy.costPrice;
                delete bvCopy.purchaseCost;
                delete bvCopy.wholesalePrice;
                delete bvCopy.supplierId;
                delete bvCopy.supplierName;
                delete bvCopy.purchaseBillRef;
                delete bvCopy.marginPercent;
              }
              return bvCopy;
            })
          : fab.barcodePriceVariants;

        const FABRIC_NUM_FIELDS = [
          'widthInches', 'gsm', 'costPrice', 'retailPrice', 'offerPrice',
          'wholesalePrice', 'minWholesaleQty', 'taxRatePercent', 'discountValue',
          'offerDiscountPercent', 'pricingVersion', 'lowStockThreshold',
        ];
        const normStockMap = projectStockMap(fab.stockByLocation);
        for (const sk of Object.keys(normStockMap)) {
          normStockMap[sk] = toFiniteNum(normStockMap[sk], 0);
        }
        const out: Record<string, any> = {
          ...coerceNumericFields(fab, FABRIC_NUM_FIELDS),
          stockByLocation: normStockMap,
          ...(safeVariants !== undefined ? { variants: safeVariants } : {}),
          ...(safeBarcodeVariants !== undefined ? { barcodePriceVariants: safeBarcodeVariants } : {}),
        };

        if (hideSensitiveCatalog) {
          delete out.costPrice;
          delete out.purchaseCost;
          delete out.purchasePrice;
          delete out.lastPurchasePrice;
          delete out.landedCost;
          delete out.unitCost;
          delete out.wholesalePrice;
          delete out.supplierId;
          delete out.supplierName;
          delete out.vendorCode;
          delete out.millContact;
          delete out.purchaseBillRef;
          delete out.sourcingNotes;
          delete out.sourcingInfo;
          delete out.marginPercent;
          delete out.avgUnitCost;
          delete out.totalValuation;
          delete out.valuation;
        }
        return out;
      });

      return { ...paged, rows: projected, fabrics: projected, branchFilter: scope.effectiveBranch || 'all' };
    });
  });

  app.post('/api/erp/query/settings', apiRateLimiter, async (req, res) => {
    const allowed = [
      'super_admin', 'branch_admin', 'store_manager', 'inventory_manager',
      'cashier', 'accountant', 'auditor', 'wholesale_manager',
      'cutting_master', 'tailor_master', 'staff',
    ];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, liveUser }) => {
      let raw: Record<string, any> | null = null;
      if (conn) {
        try {
          const [rows]: any = await conn.query('SELECT * FROM `store_settings` WHERE `id` = ? LIMIT 1', ['global_config']);
          const row = Array.isArray(rows) && rows[0] ? parseRowJsonFields(rows[0]) : null;
          if (row) {
            const baseJson =
              row.settingsJson && typeof row.settingsJson === 'object' && !Array.isArray(row.settingsJson)
                ? row.settingsJson
                : {};
            raw = {
              ...baseJson,
              ...(row.featureModules !== undefined ? { featureModules: row.featureModules } : {}),
              ...(row.updatedAt !== undefined ? { updatedAt: row.updatedAt } : {}),
            };
          } else {
            const [rows2]: any = await conn.query('SELECT * FROM `store_settings` WHERE `id` = ? LIMIT 1', ['store_main']);
            const row2 = Array.isArray(rows2) && rows2[0] ? parseRowJsonFields(rows2[0]) : null;
            if (row2) {
              const baseJson2 =
                row2.settingsJson && typeof row2.settingsJson === 'object' && !Array.isArray(row2.settingsJson)
                  ? row2.settingsJson
                  : {};
              raw = {
                ...baseJson2,
                ...(row2.featureModules !== undefined ? { featureModules: row2.featureModules } : {}),
                ...(row2.updatedAt !== undefined ? { updatedAt: row2.updatedAt } : {}),
              };
            }
          }
        } catch (err: any) {
          if (err?.code === 'ER_NO_SUCH_TABLE') {
            throw new RedTeamSecurityError(
              'SCHEMA_TABLE_MISSING',
              'SCHEMA_TABLE_MISSING: Required table "store_settings" does not exist.',
              503
            );
          }
          throw err;
        }
      } else if (fsDb) {
        const snap = await fsDb.collection('storeSettings').doc('global_config').get();
        raw = snap.exists ? (snap.data() || {}) : null;
      }

      if (!raw) {
        return { settings: null };
      }

      // Inspect server-side WhatsApp provider secret vault flags without returning secret strings
      let waSecretFlags = {
        hasMetaAccessToken: false,
        hasTwilioAuthToken: false,
        hasCustomWebhookSecret: false,
      };
      if (conn) {
        try {
          const [secRows]: any = await conn.query(
            'SELECT `metaAccessToken`, `twilioAuthToken`, `customWebhookSecret` FROM `whatsapp_provider_secrets` WHERE `id` = ? LIMIT 1',
            ['global_config']
          );
          const secRow = Array.isArray(secRows) ? secRows[0] : null;
          if (secRow) {
            waSecretFlags = {
              hasMetaAccessToken: Boolean(secRow.metaAccessToken && String(secRow.metaAccessToken).trim().length > 0),
              hasTwilioAuthToken: Boolean(secRow.twilioAuthToken && String(secRow.twilioAuthToken).trim().length > 0),
              hasCustomWebhookSecret: Boolean(secRow.customWebhookSecret && String(secRow.customWebhookSecret).trim().length > 0),
            };
          }
        } catch {}
      } else if (fsDb) {
        try {
          const secSnap = await fsDb.collection('whatsappProviderSecrets').doc('global_config').get();
          const secData = secSnap.exists ? (secSnap.data() || {}) : null;
          if (secData) {
            waSecretFlags = {
              hasMetaAccessToken: Boolean(secData.metaAccessToken && String(secData.metaAccessToken).trim().length > 0),
              hasTwilioAuthToken: Boolean(secData.twilioAuthToken && String(secData.twilioAuthToken).trim().length > 0),
              hasCustomWebhookSecret: Boolean(secData.customWebhookSecret && String(secData.customWebhookSecret).trim().length > 0),
            };
          }
        } catch {}
      }

      // Always scrub credentials / sensitive secrets from any API response
      const dummySession = resolveDummyAdminFromSettings(raw, liveUser);
      const sanitizeDbAndSecrets = (s: Record<string, any>) => {
        const copy = stripWhatsAppSecretsFromSettings(s);
        if (dummySession.settings && liveUser.role === 'super_admin' && !dummySession.isDummyAdmin) {
          copy.dummyAdminSettings = dummySession.settings;
        } else {
          delete copy.dummyAdminSettings;
        }
        delete copy.apiKeys;
        delete copy.internalSecrets;
        if (copy.whatsAppSettings && typeof copy.whatsAppSettings === 'object') {
          copy.whatsAppSettings = {
            ...copy.whatsAppSettings,
            ...waSecretFlags,
          };
        }
        if (copy.databaseConfig && typeof copy.databaseConfig === 'object') {
          copy.databaseConfig = {
            ...copy.databaseConfig,
            password: '',
            connectionUri: typeof copy.databaseConfig.connectionUri === 'string'
              ? copy.databaseConfig.connectionUri.replace(/:([^:@]+)@/, ':***@')
              : '',
          };
        }
        return copy;
      };

      if (liveUser.role === 'super_admin' && !dummySession.isDummyAdmin) {
        return { settings: sanitizeDbAndSecrets(raw), projection: 'super_admin' };
      }

      const rawWa = raw.whatsAppSettings && typeof raw.whatsAppSettings === 'object' ? raw.whatsAppSettings : {};
      const safeOperationalWhatsApp = {
        enabled: Boolean(rawWa.enabled !== false),
        provider: rawWa.provider || 'wa_link',
        defaultCountryCode: rawWa.defaultCountryCode || '+94',
        queueWhenOffline: Boolean(rawWa.queueWhenOffline !== false),
        autoRetryOfflineOnReconnect: Boolean(rawWa.autoRetryOfflineOnReconnect ?? rawWa.autoFlushOfflineQueueOnReconnect ?? true),
        fallbackToWaLinkWhenGatewayDown: Boolean(rawWa.fallbackToWaLinkWhenGatewayDown !== false),
        quietHoursEnabled: Boolean(rawWa.quietHoursEnabled),
        quietHoursStart: rawWa.quietHoursStart || '21:30',
        quietHoursEnd: rawWa.quietHoursEnd || '08:30',
        maxMessagesPerMinute: Number(rawWa.maxMessagesPerMinute ?? rawWa.rateLimitPerMinute ?? 25),
        crmCooldownHours: Number(rawWa.crmCooldownHours ?? 48),
        autoRunCrmOnLoad: Boolean(rawWa.autoRunCrmOnLoad),
        autoSendCreditReminder: Boolean(rawWa.autoSendCreditReminder !== false),
        autoSendChequeDueAlert: Boolean(rawWa.autoSendChequeDueAlert !== false),
        autoSendChequeBounceAlert: Boolean(rawWa.autoSendChequeBounceAlert !== false),
        autoSendTailoringReady: Boolean(rawWa.autoSendTailoringReady !== false),
        autoSendSupplierDueAlert: Boolean(rawWa.autoSendSupplierDueAlert !== false),
        autoSendLoyaltyMilestone: Boolean(rawWa.autoSendLoyaltyMilestone !== false),
        autoSendWinbackAlert: Boolean(rawWa.autoSendWinbackAlert),
        templates: rawWa.templates || undefined,
        ...waSecretFlags,
      };

      // Public + POS-safe operational fields only (no databaseConfig, no security/infra internals)
      const publicSafeFields = {
        businessName: raw.businessName || raw.storeName || '',
        tagline: raw.tagline || '',
        phone: raw.phone || '',
        email: raw.email || '',
        address: raw.address || '',
        currencySymbol: raw.currencySymbol || '',
        currencyCode: raw.currencyCode || '',
        dashboardLogoUrl: raw.dashboardLogoUrl || '',
        printerLogoUrl: raw.printerLogoUrl || '',
        websiteLogoUrl: raw.websiteLogoUrl || '',
        faviconUrl: raw.faviconUrl || '',
        showLogoOnReceipt: Boolean(raw.showLogoOnReceipt),
        branchPhoneContacts: raw.branchPhoneContacts || [],
        invoicePrefix: raw.invoicePrefix || '',
        receiptPaperSize: raw.receiptPaperSize || 'thermal_80mm',
        showTaxBreakupOnReceipt: Boolean(raw.showTaxBreakupOnReceipt),
        termsAndConditions: raw.termsAndConditions || '',
        posHeading: raw.posHeading || '',
        posSubheading: raw.posSubheading || '',
        posAnnouncement: raw.posAnnouncement || '',
        posBadgeText: raw.posBadgeText || '',
        isTaxEnabled: raw.isTaxEnabled,
        defaultTaxRatePercent: raw.defaultTaxRatePercent,
        taxInclusivePricing: Boolean(raw.taxInclusivePricing),
        scannerMode: raw.scannerMode || 'instant_add',
        customCategories: raw.customCategories || [],
        customWeaveTypes: raw.customWeaveTypes || [],
        customUnits: raw.customUnits || [],
        customPaymentMethods: raw.customPaymentMethods || [],
        customTaxSlabs: raw.customTaxSlabs || [],
        whatsAppSettings: safeOperationalWhatsApp,
        ...(raw.featureModules && typeof raw.featureModules === 'object' ? { featureModules: raw.featureModules } : {}),
        ...(raw.dashboardSettings && typeof raw.dashboardSettings === 'object' ? { dashboardSettings: raw.dashboardSettings } : {}),
        ...(raw.chequeManagerSettings && typeof raw.chequeManagerSettings === 'object' ? { chequeManagerSettings: raw.chequeManagerSettings } : {}),
        ...(raw.navbarKpiSettings && typeof raw.navbarKpiSettings === 'object' ? { navbarKpiSettings: raw.navbarKpiSettings } : {}),
        ...(raw.loyaltySettings && typeof raw.loyaltySettings === 'object' ? { loyaltySettings: raw.loyaltySettings } : {}),
        ...(raw.receiptColumns && typeof raw.receiptColumns === 'object' ? { receiptColumns: raw.receiptColumns } : {}),
        ...(raw.invoiceHeader && typeof raw.invoiceHeader === 'object' ? { invoiceHeader: raw.invoiceHeader } : {}),
        ...(raw.documentPaperSettings && typeof raw.documentPaperSettings === 'object' ? { documentPaperSettings: raw.documentPaperSettings } : {}),
        ...(Array.isArray(raw.posTerminals) ? { posTerminals: raw.posTerminals } : {}),
        ...(raw.receiptFontWeight ? { receiptFontWeight: raw.receiptFontWeight } : {}),
        ...(raw.receiptBaseFontSizePx !== undefined ? { receiptBaseFontSizePx: raw.receiptBaseFontSizePx } : {}),
        ...(raw.receiptLineHeight !== undefined ? { receiptLineHeight: raw.receiptLineHeight } : {}),
        ...(raw.selectedReceiptPrinterId ? { selectedReceiptPrinterId: raw.selectedReceiptPrinterId } : {}),
        ...(raw.selectedBarcodePrinterId ? { selectedBarcodePrinterId: raw.selectedBarcodePrinterId } : {}),
        ...(raw.themeMode ? { themeMode: raw.themeMode } : {}),
        ...(dummySession.isDummyAdmin && dummySession.settings ? { dummyAdminSettings: dummySession.settings } : {}),
      };

      if (['branch_admin', 'store_manager', 'accountant', 'auditor'].includes(liveUser.role)) {
        return {
          settings: {
            ...publicSafeFields,
            allowNegativeStockSale: Boolean(raw.allowNegativeStockSale),
            defaultLowStockThreshold: raw.defaultLowStockThreshold ?? 5,
            invoiceNumberingScope: raw.invoiceNumberingScope || 'branch_unique',
            purchaseBillPrefix: raw.purchaseBillPrefix || '',
            transferPrefix: raw.transferPrefix || '',
            wholesalePrefix: raw.wholesalePrefix || '',
            billingCounters: raw.billingCounters || [],
            pettyCashCategories: raw.pettyCashCategories || [],
            vendorCategories: raw.vendorCategories || [],
            customCustomerCategories: raw.customCustomerCategories || [],
          },
          projection: 'manager_operational',
        };
      }

      return { settings: publicSafeFields, projection: 'pos_operational' };
    });
  });

  // Role-restricted, branch-scoped operational hydration for Role Dashboards (MySQL + Firestore parity)
  app.post('/api/erp/query/operations', apiRateLimiter, async (req, res) => {
    const allowed = [
      'super_admin',
      'branch_admin',
      'store_manager',
      'inventory_manager',
      'cashier',
      'accountant',
      'wholesale_manager',
      'cutting_master',
      'tailor_master',
      'auditor',
      'staff',
    ] as const;
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, liveUser, scope }) => {
      if ('error' in scope) return {};
      const r = liveUser.role;
      const canReturns = ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'auditor', 'wholesale_manager'].includes(r);
      const canCheques = ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'].includes(r);
      const canWholesale = ['super_admin', 'branch_admin', 'store_manager', 'wholesale_manager', 'accountant', 'auditor'].includes(r);
      const canTailoring = ['super_admin', 'branch_admin', 'store_manager', 'cutting_master', 'tailor_master', 'cashier'].includes(r);
      const canTransfers = ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'accountant', 'auditor'].includes(r);
      const canFloatAlerts = ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'].includes(r);
      const canActivityLogs = ['super_admin', 'branch_admin', 'store_manager', 'auditor'].includes(r);
      const canHandExchanges = ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'].includes(r);
      const canShifts = ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'auditor'].includes(r);
      const canStorefrontSessions = ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'].includes(r);
      const canSystemAlerts = ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'accountant', 'auditor'].includes(r);
      const canSupplierOps = ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'accountant', 'auditor'].includes(r);
      const canRemnants = ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'cashier', 'accountant', 'auditor', 'staff'].includes(r);
      const canChats = ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'staff'].includes(r);
      const canWhatsApp = ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'wholesale_manager', 'tailor_master', 'auditor', 'staff'].includes(r);
      const hideCosts = ['cashier', 'staff', 'cutting_master', 'tailor_master'].includes(r);
      const limit = Math.min(Math.max(1, scope.limit || 200), 200);
      const branch = scope.effectiveBranch || '';

      const safeMysqlList = async (
        table: string,
        opts: { whereSql?: string; params?: any[]; orderBySql?: string; maxRows?: number } = {}
      ): Promise<Record<string, any>[]> => {
        if (!conn) return [];
        try {
          const where = opts.whereSql ? `WHERE ${opts.whereSql}` : '';
          const order = opts.orderBySql ? `ORDER BY ${opts.orderBySql}` : 'ORDER BY `id` DESC';
          const [rows]: any = await conn.query(
            `SELECT * FROM \`${table}\` ${where} ${order} LIMIT ?`,
            [...(opts.params || []), opts.maxRows || limit]
          );
          return Array.isArray(rows) ? rows.map(parseRowJsonFields) : [];
        } catch (err: any) {
          if (err?.code === 'ER_NO_SUCH_TABLE' || err?.code === 'ER_BAD_FIELD_ERROR') {
            return [];
          }
          throw err;
        }
      };

      const safeFsList = async (
        collection: string,
        filters: Array<{ field: string; op: string; value: any }>
      ): Promise<Record<string, any>[]> => {
        if (!fsDb) return [];
        try {
          return await queryFirestoreFiltered(fsDb, collection, filters, { maxDocs: limit });
        } catch {
          return [];
        }
      };

      let returnsOut: Record<string, any>[] = [];
      let chequesOut: Record<string, any>[] = [];
      let wholesaleOut: Record<string, any>[] = [];
      let tailoringOut: Record<string, any>[] = [];
      let transfersOut: Record<string, any>[] = [];
      let stockTransferNotesOut: Record<string, any>[] = [];
      let floatAlertsOut: Record<string, any>[] = [];
      let activityLogsOut: Record<string, any>[] = [];
      let handExchangesOut: Record<string, any>[] = [];
      let shiftsOut: Record<string, any>[] = [];
      let storefrontSessionsOut: Record<string, any>[] = [];
      let systemAlertsOut: Record<string, any>[] = [];
      let branchChatsOut: Record<string, any>[] = [];
      let dayClosingReportsOut: Record<string, any>[] = [];
      let interBranchSettlementsOut: Record<string, any>[] = [];
      let fabricRemnantsOut: Record<string, any>[] = [];
      let purchaseOrdersOut: Record<string, any>[] = [];
      let vendorReturnsOut: Record<string, any>[] = [];
      let supplierPaymentRemindersOut: Record<string, any>[] = [];
      let rfqsOut: Record<string, any>[] = [];
      let supplierQuotationsOut: Record<string, any>[] = [];
      let pricingRulesOut: Record<string, any>[] = [];
      let storefrontOrdersOut: Record<string, any>[] = [];
      let whatsAppNotificationsOut: Record<string, any>[] = [];
      let whatsAppCampaignsOut: Record<string, any>[] = [];
      let whatsAppCrmRulesOut: Record<string, any>[] = [];

      if (conn) {
        const locWhere = branch ? '`locationId` = ?' : '';
        const locParams = branch ? [branch] : [];
        const locNullableWhere = branch ? '(`locationId` = ? OR `locationId` IS NULL OR `locationId` = \'\')' : '';
        const transferWhere = branch ? '(`fromLocationId` = ? OR `toLocationId` = ?)' : '';
        const transferParams = branch ? [branch, branch] : [];
        const stnWhere = branch ? '(`sourceLocationId` = ? OR `destinationLocationId` = ? OR `fromLocationId` = ? OR `toLocationId` = ?)' : '';
        const stnParams = branch ? [branch, branch, branch, branch] : [];
        const settleWhere = branch ? '(`originLocationId` = ? OR `returningLocationId` = ?)' : '';
        const settleParams = branch ? [branch, branch] : [];

        const [
          rets, chqs, ws, tail, xfers, stns, floats, logs, handEx, shfts, sfSess, sysAl,
          chats, dayCloses, settlements, remnants, pos, vReturns, supRem, rfqs, quotes, pRules, sfOrders, waNotifs, waCamps, waRules,
        ] = await Promise.all([
          canReturns
            ? safeMysqlList('returns', { whereSql: locWhere, params: locParams, orderBySql: '`date` DESC, `id` DESC' })
            : Promise.resolve([]),
          canCheques
            ? safeMysqlList('cheques', { whereSql: locWhere, params: locParams, orderBySql: '`id` DESC' })
            : Promise.resolve([]),
          canWholesale
            ? safeMysqlList('wholesale_orders', { whereSql: locWhere, params: locParams, orderBySql: '`id` DESC' })
            : Promise.resolve([]),
          canTailoring
            ? safeMysqlList('tailoring_orders', { whereSql: locWhere, params: locParams, orderBySql: '`id` DESC' })
            : Promise.resolve([]),
          canTransfers
            ? safeMysqlList('stock_transfers', { whereSql: transferWhere, params: transferParams, orderBySql: '`id` DESC' })
            : Promise.resolve([]),
          canTransfers
            ? safeMysqlList('stock_transfer_notes', { whereSql: stnWhere, params: stnParams, orderBySql: '`id` DESC' })
            : Promise.resolve([]),
          canFloatAlerts
            ? safeMysqlList('float_discrepancy_alerts', { whereSql: locWhere, params: locParams, orderBySql: '`id` DESC' })
            : Promise.resolve([]),
          canActivityLogs
            ? safeMysqlList('activity_logs', { whereSql: locWhere, params: locParams, orderBySql: '`timestamp` DESC, `id` DESC', maxRows: Math.min(limit, 200) })
            : Promise.resolve([]),
          canHandExchanges
            ? safeMysqlList('hand_exchanges', { whereSql: locWhere, params: locParams, orderBySql: '`date` DESC, `id` DESC' })
            : Promise.resolve([]),
          canShifts
            ? safeMysqlList('pos_shifts', { whereSql: locWhere, params: locParams, orderBySql: '`openedAt` DESC, `id` DESC' })
            : Promise.resolve([]),
          canStorefrontSessions
            ? safeMysqlList('storefront_sessions', { orderBySql: '`timestamp` DESC, `id` DESC' })
            : Promise.resolve([]),
          canSystemAlerts
            ? safeMysqlList('system_alerts', { whereSql: locWhere, params: locParams, orderBySql: '`id` DESC' })
            : Promise.resolve([]),
          canChats
            ? safeMysqlList('branch_chats', { whereSql: locWhere, params: locParams, orderBySql: '`lastActivityAt` DESC, `id` DESC' })
            : Promise.resolve([]),
          canShifts
            ? safeMysqlList('day_closing_reports', { whereSql: locWhere, params: locParams, orderBySql: '`date` DESC, `id` DESC' })
            : Promise.resolve([]),
          canReturns
            ? safeMysqlList('inter_branch_settlements', { whereSql: settleWhere, params: settleParams, orderBySql: '`date` DESC, `id` DESC' })
            : Promise.resolve([]),
          canRemnants
            ? safeMysqlList('fabric_remnants', { whereSql: locWhere, params: locParams, orderBySql: '`id` DESC' })
            : Promise.resolve([]),
          canSupplierOps
            ? safeMysqlList('purchase_orders', { whereSql: locWhere, params: locParams, orderBySql: '`id` DESC' })
            : Promise.resolve([]),
          canSupplierOps
            ? safeMysqlList('vendor_returns', { whereSql: locWhere, params: locParams, orderBySql: '`date` DESC, `id` DESC' })
            : Promise.resolve([]),
          canSupplierOps
            ? safeMysqlList('supplier_payment_reminders', { whereSql: locNullableWhere, params: locParams, orderBySql: '`createdAt` DESC, `id` DESC' })
            : Promise.resolve([]),
          canSupplierOps
            ? safeMysqlList('rfqs', { whereSql: locWhere, params: locParams, orderBySql: '`id` DESC' })
            : Promise.resolve([]),
          canSupplierOps
            ? safeMysqlList('supplier_quotations', { whereSql: locWhere, params: locParams, orderBySql: '`id` DESC' })
            : Promise.resolve([]),
          safeMysqlList('pricing_rules', { orderBySql: '`priority` DESC, `id` ASC' }),
          safeMysqlList('storefront_orders', { whereSql: locNullableWhere, params: locParams, orderBySql: '`id` DESC' }),
          canWhatsApp
            ? safeMysqlList('whatsapp_notifications', { whereSql: locNullableWhere, params: locParams, orderBySql: '`sentAt` DESC, `id` DESC' })
            : Promise.resolve([]),
          canWhatsApp
            ? safeMysqlList('whatsapp_campaigns', { whereSql: locNullableWhere, params: locParams, orderBySql: '`createdAt` DESC, `id` DESC' })
            : Promise.resolve([]),
          canWhatsApp
            ? safeMysqlList('whatsapp_crm_rules', { whereSql: locNullableWhere, params: locParams, orderBySql: '`id` ASC' })
            : Promise.resolve([]),
        ]);

        returnsOut = rets;
        chequesOut = chqs;
        wholesaleOut = ws;
        tailoringOut = tail;
        transfersOut = xfers;
        stockTransferNotesOut = stns;
        floatAlertsOut = floats;
        activityLogsOut = logs;
        handExchangesOut = handEx;
        shiftsOut = shfts;
        storefrontSessionsOut = sfSess;
        systemAlertsOut = sysAl;
        branchChatsOut = chats;
        dayClosingReportsOut = dayCloses;
        interBranchSettlementsOut = settlements;
        fabricRemnantsOut = remnants;
        purchaseOrdersOut = pos;
        vendorReturnsOut = vReturns;
        supplierPaymentRemindersOut = supRem;
        rfqsOut = rfqs;
        supplierQuotationsOut = quotes;
        pricingRulesOut = pRules;
        storefrontOrdersOut = sfOrders;
        whatsAppNotificationsOut = waNotifs;
        whatsAppCampaignsOut = waCamps;
        whatsAppCrmRulesOut = waRules;
      } else if (fsDb) {
        const locFilter = branch ? [{ field: 'locationId', op: '==', value: branch }] : [];
        const [
          rets, chqs, ws, tail, xfers, stns, floats, logs, handEx, shfts, sfSess, sysAl,
          chats, dayCloses, settlements, remnants, pos, vReturns, supRem, rfqs, quotes, pRules, sfOrders, waNotifs, waCamps, waRules,
        ] = await Promise.all([
          canReturns ? safeFsList('returns', locFilter) : Promise.resolve([]),
          canCheques ? safeFsList('cheques', locFilter) : Promise.resolve([]),
          canWholesale ? safeFsList('wholesaleOrders', locFilter) : Promise.resolve([]),
          canTailoring ? safeFsList('tailoringOrders', locFilter) : Promise.resolve([]),
          canTransfers ? safeFsList('stockTransfers', []) : Promise.resolve([]),
          canTransfers ? safeFsList('stockTransferNotes', []) : Promise.resolve([]),
          canFloatAlerts ? safeFsList('floatDiscrepancyAlerts', locFilter) : Promise.resolve([]),
          canActivityLogs ? safeFsList('activityLogs', locFilter) : Promise.resolve([]),
          canHandExchanges ? safeFsList('handExchanges', locFilter) : Promise.resolve([]),
          canShifts ? safeFsList('posShifts', locFilter) : Promise.resolve([]),
          canStorefrontSessions ? safeFsList('storefrontSessions', []) : Promise.resolve([]),
          canSystemAlerts ? safeFsList('systemAlerts', locFilter) : Promise.resolve([]),
          canChats ? safeFsList('branchChats', locFilter) : Promise.resolve([]),
          canShifts ? safeFsList('dayClosingReports', locFilter) : Promise.resolve([]),
          canReturns ? safeFsList('interBranchSettlements', []) : Promise.resolve([]),
          canRemnants ? safeFsList('fabricRemnants', locFilter) : Promise.resolve([]),
          canSupplierOps ? safeFsList('purchaseOrders', locFilter) : Promise.resolve([]),
          canSupplierOps ? safeFsList('vendorReturns', locFilter) : Promise.resolve([]),
          canSupplierOps ? safeFsList('supplierPaymentReminders', []) : Promise.resolve([]),
          canSupplierOps ? safeFsList('rfqs', []) : Promise.resolve([]),
          canSupplierOps ? safeFsList('supplierQuotations', []) : Promise.resolve([]),
          safeFsList('pricingRules', []),
          safeFsList('storefrontOrders', []),
          canWhatsApp ? safeFsList('whatsAppNotifications', []) : Promise.resolve([]),
          canWhatsApp ? safeFsList('whatsAppCampaigns', []) : Promise.resolve([]),
          canWhatsApp ? safeFsList('whatsAppCrmRules', []) : Promise.resolve([]),
        ]);

        const branchMatchesOrEmpty = (row: Record<string, any>) =>
          !branch || !row.locationId || String(row.locationId) === branch;

        returnsOut = rets;
        chequesOut = chqs;
        wholesaleOut = ws;
        tailoringOut = tail;
        transfersOut = xfers.filter(
          (t) => !branch || t.fromLocationId === branch || t.toLocationId === branch
        );
        stockTransferNotesOut = stns.filter(
          (t) =>
            !branch ||
            t.fromLocationId === branch ||
            t.toLocationId === branch ||
            t.sourceLocationId === branch ||
            t.destinationLocationId === branch
        );
        floatAlertsOut = floats;
        activityLogsOut = logs;
        handExchangesOut = handEx;
        shiftsOut = shfts;
        storefrontSessionsOut = sfSess;
        systemAlertsOut = sysAl;
        branchChatsOut = chats;
        dayClosingReportsOut = dayCloses;
        interBranchSettlementsOut = settlements.filter(
          (s) => !branch || s.originLocationId === branch || s.returningLocationId === branch
        );
        fabricRemnantsOut = remnants;
        purchaseOrdersOut = pos;
        vendorReturnsOut = vReturns;
        supplierPaymentRemindersOut = supRem.filter(branchMatchesOrEmpty);
        rfqsOut = rfqs.filter((q) => !branch || q.locationId === branch || q.branchId === branch);
        supplierQuotationsOut = quotes.filter((q) => !branch || q.locationId === branch || q.branchId === branch);
        pricingRulesOut = pRules.filter(branchMatchesOrEmpty);
        storefrontOrdersOut = sfOrders.filter(branchMatchesOrEmpty);
        whatsAppNotificationsOut = waNotifs.filter(branchMatchesOrEmpty);
        whatsAppCampaignsOut = waCamps.filter(branchMatchesOrEmpty);
        whatsAppCrmRulesOut = waRules.filter(branchMatchesOrEmpty);
      }

      // Apply strict numeric normalization & role-based cost redaction
      returnsOut = returnsOut.map((row) => {
        const n = coerceNumericFields(row, ['totalRefundValue', 'taxReversedTotal', 'differenceAmount', 'exchangeItemsTotal']);
        if (!hideCosts) return n;
        const { costReversedTotal: _c, cogsReversed: _g, unitCost: _u, ...safeRow } = n;
        return safeRow;
      });
      chequesOut = chequesOut.map((row) => {
        const n = coerceNumericFields(row, [
          'amount',
          'partyAccountDeltaApplied',
          'endorsedSupplierDeltaApplied',
          'bankBalanceApplied',
          'reminderDaysBefore',
        ]);
        let parsedReminderConfig = n.reminderConfig;
        if (!parsedReminderConfig && typeof n.reminderConfigJson === 'string' && n.reminderConfigJson.trim().startsWith('{')) {
          try { parsedReminderConfig = JSON.parse(n.reminderConfigJson); } catch {}
        } else if (n.reminderConfigJson && typeof n.reminderConfigJson === 'object') {
          parsedReminderConfig = n.reminderConfigJson;
        }
        let parsedAttachments = n.attachments;
        if (!parsedAttachments && typeof n.attachmentsJson === 'string' && n.attachmentsJson.trim().startsWith('[')) {
          try { parsedAttachments = JSON.parse(n.attachmentsJson); } catch {}
        } else if (Array.isArray(n.attachmentsJson)) {
          parsedAttachments = n.attachmentsJson;
        }
        return {
          ...n,
          isOwnCheque: n.isOwnCheque === undefined ? true : Boolean(n.isOwnCheque),
          isArchived: Boolean(n.isArchived),
          isThirdPartyEndorsed: Boolean(n.isThirdPartyEndorsed),
          reminderEnabled: Boolean(n.reminderEnabled),
          statusHistory: Array.isArray(n.statusHistory) ? n.statusHistory : [],
          ...(parsedReminderConfig ? { reminderConfig: parsedReminderConfig } : {}),
          ...(parsedAttachments ? { attachments: parsedAttachments } : {}),
        };
      });
      wholesaleOut = wholesaleOut.map((row) => coerceNumericFields(row, ['subtotal', 'taxAmount', 'shippingCharges', 'totalAmount', 'paidAmount', 'balanceDue', 'baleCount']));
      tailoringOut = tailoringOut.map((row) => {
        const n = coerceNumericFields(row, [
          'fabricMetersConsumed',
          'metersConsumed',
          'storeFabricMeters',
          'stitchingCharge',
          'fabricCharge',
          'liningCharge',
          'materialCharge',
          'actualMaterialCost',
          'materialUnitCostAtConsumption',
          'totalAmount',
          'advancePaid',
          'balanceDue',
        ]);
        if (!hideCosts) return n;
        const { actualMaterialCost: _a, materialUnitCostAtConsumption: _m, ...safeRow } = n;
        return safeRow;
      });
      stockTransferNotesOut = stockTransferNotesOut.map((row) => {
        const n = coerceNumericFields(row, ['totalQty', 'totalMeters', 'totalRolls', 'packageCount', 'totalValue', 'inTransitTotalCost', 'totalVarianceMeters', 'totalVarianceCost']);
        if (!hideCosts) return n;
        const { inTransitTotalCost: _t, totalValue: _v, totalVarianceCost: _vc, ...safeRow } = n;
        return safeRow;
      });
      floatAlertsOut = floatAlertsOut.map((row) => coerceNumericFields(row, ['amount', 'expectedCash', 'declaredFloat', 'discrepancyAmount', 'previousShiftClosingFloat', 'enteredOpeningFloat']));
      activityLogsOut = activityLogsOut.map((row) => {
        const n = coerceNumericFields(row, ['amount']);
        const actionType = String(n.actionType || n.action || 'system');
        const operatorId = String(n.operatorId || n.actorId || '');
        const operatorName = String(n.operatorName || n.performedBy || 'System');
        const referenceId = n.referenceId ?? n.targetId ?? undefined;
        return {
          ...n,
          actionType,
          operatorId,
          operatorName,
          ...(referenceId !== undefined && referenceId !== null && referenceId !== ''
            ? { referenceId: String(referenceId) }
            : {}),
          summary: String(n.summary ?? ''),
          timestamp: String(n.timestamp ?? ''),
        };
      });
      handExchangesOut = handExchangesOut.map((row) => coerceNumericFields(row, ['amount', 'settledAmount']));
      shiftsOut = shiftsOut.map((row) => coerceNumericFields(row, [
        'openingFloat', 'cashSales', 'cardSales', 'creditSales', 'chequeSales',
        'totalSalesAmount', 'expectedCashAtClose', 'totalBillsProcessed', 'cashRefunds', 'cashExpenses', 'nonSaleCashIn',
      ]));
      storefrontSessionsOut = storefrontSessionsOut.map((row) => coerceNumericFields(row, ['durationSeconds', 'totalProductViews', 'totalInquiries']));
      dayClosingReportsOut = dayClosingReportsOut.map((row) => coerceNumericFields(row, [
        'totalSales', 'grossSales', 'totalGrossSales', 'netSales', 'taxCollected', 'discountGiven', 'totalDiscountsGiven',
        'billsCount', 'totalInvoicesCount', 'itemsSoldCount', 'totalRefundsAmount', 'cashSalesExpected', 'totalCashSales',
        'cardSalesTotal', 'totalCardSales', 'upiSalesTotal', 'totalUpiSales', 'chequeSalesTotal', 'totalChequeSales',
        'creditUdharSalesTotal', 'totalCreditSales', 'openingFloat', 'openingCashFloat', 'cashInExpenses',
        'expectedCashInDrawer', 'actualCountedCash', 'countedPhysicalCash', 'varianceAmount', 'cashVariance',
      ]));
      interBranchSettlementsOut = interBranchSettlementsOut.map((row) => coerceNumericFields(row, ['amount']));
      fabricRemnantsOut = fabricRemnantsOut.map((row) => coerceNumericFields(row, ['lengthMeters', 'originalRetailPricePerMeter', 'discountPercent', 'totalDiscountedPrice']));
      purchaseOrdersOut = purchaseOrdersOut.map((row) => coerceNumericFields(row, ['totalAmount', 'paidAmount']));
      vendorReturnsOut = vendorReturnsOut.map((row) => coerceNumericFields(row, ['totalMeters', 'subtotal', 'taxAdjustment', 'totalDebitAmount']));
      supplierPaymentRemindersOut = supplierPaymentRemindersOut.map((row) => coerceNumericFields(row, ['amount', 'recurringDay']));
      supplierQuotationsOut = supplierQuotationsOut.map((row) => coerceNumericFields(row, ['subtotal', 'taxAmount', 'totalAmount', 'grandTotal', 'leadTimeDays']));
      storefrontOrdersOut = storefrontOrdersOut.map((row) => coerceNumericFields(row, ['subtotal', 'taxAmount', 'shippingCharges', 'grandTotal']));
      whatsAppNotificationsOut = whatsAppNotificationsOut.map((row) => ({ ...row, createdOffline: Boolean(row.createdOffline) }));
      whatsAppCampaignsOut = whatsAppCampaignsOut.map((row) => coerceNumericFields(row, ['recipientCount', 'sentCount', 'failedCount', 'queuedOfflineCount']));
      whatsAppCrmRulesOut = whatsAppCrmRulesOut.map((row) => ({
        ...coerceNumericFields(row, ['daysOffset', 'cooldownDays', 'minAmountThreshold', 'lastDispatchedCount']),
        enabled: Boolean(row.enabled),
      }));

      return {
        returns: returnsOut,
        cheques: chequesOut,
        wholesaleOrders: wholesaleOut,
        tailoringOrders: tailoringOut,
        stockTransfers: transfersOut,
        stockTransferNotes: stockTransferNotesOut,
        floatDiscrepancyAlerts: floatAlertsOut,
        activityLogs: activityLogsOut,
        handExchanges: handExchangesOut,
        shifts: shiftsOut,
        storefrontSessions: storefrontSessionsOut,
        systemAlerts: systemAlertsOut,
        branchChats: branchChatsOut,
        dayClosingReports: dayClosingReportsOut,
        interBranchSettlements: interBranchSettlementsOut,
        fabricRemnants: fabricRemnantsOut,
        purchaseOrders: purchaseOrdersOut,
        vendorReturns: vendorReturnsOut,
        supplierPaymentReminders: supplierPaymentRemindersOut,
        rfqs: rfqsOut,
        supplierQuotations: supplierQuotationsOut,
        pricingRules: pricingRulesOut,
        storefrontOrders: storefrontOrdersOut,
        whatsAppNotifications: whatsAppNotificationsOut,
        whatsAppCampaigns: whatsAppCampaignsOut,
        whatsAppCrmRules: whatsAppCrmRulesOut,
        branchFilter: branch || 'all',
      };
    });
  });

  // ============================================================================
  // WHATSAPP MARKETING & AUTOMATED CRM SERVER GATEWAY (MySQL + Firestore Parity)
  // ============================================================================
  const waDispatchWindows = new Map<string, number[]>();
  const checkWhatsAppThrottle = (actorKey: string, maxPerMinute: number): boolean => {
    const cap = Math.max(1, Math.min(200, Math.round(maxPerMinute || 20)));
    const now = Date.now();
    const recent = (waDispatchWindows.get(actorKey) || []).filter((ts) => now - ts < 60_000);
    if (recent.length >= cap) {
      waDispatchWindows.set(actorKey, recent);
      return false;
    }
    recent.push(now);
    waDispatchWindows.set(actorKey, recent);
    return true;
  };

  async function loadServerWhatsAppSettingsAndSecrets(ctx: {
    conn: mysql.Connection | null;
    fsDb: FirestoreAdminLike | null;
  }): Promise<{ settings: Record<string, any>; waSettings: Record<string, any>; secrets: WhatsAppProviderSecretBundle }> {
    let settings: Record<string, any> = {};
    const secrets: WhatsAppProviderSecretBundle = {
      metaAccessToken: '',
      twilioAuthToken: '',
      customWebhookSecret: '',
    };
    if (ctx.conn) {
      try {
        const [rows]: any = await ctx.conn.query(
          'SELECT * FROM `store_settings` WHERE `id` IN (?, ?) LIMIT 2',
          ['global_config', 'store_main']
        );
        const list = Array.isArray(rows) ? rows.map(parseRowJsonFields) : [];
        const chosen = list.find((r) => r.id === 'global_config') || list[0];
        if (chosen) {
          settings =
            chosen.settingsJson && typeof chosen.settingsJson === 'object' && !Array.isArray(chosen.settingsJson)
              ? chosen.settingsJson
              : chosen;
        }
      } catch {}
      try {
        const [secRows]: any = await ctx.conn.query(
          'SELECT * FROM `whatsapp_provider_secrets` WHERE `id` = ? LIMIT 1',
          ['global_config']
        );
        const sec = Array.isArray(secRows) ? secRows[0] : null;
        if (sec) {
          secrets.metaAccessToken = String(sec.metaAccessToken || '');
          secrets.twilioAuthToken = String(sec.twilioAuthToken || '');
          secrets.customWebhookSecret = String(sec.customWebhookSecret || '');
        }
      } catch {}
    } else if (ctx.fsDb) {
      try {
        const snap = await ctx.fsDb.collection('storeSettings').doc('global_config').get();
        settings = snap.exists ? (snap.data() || {}) : {};
      } catch {}
      try {
        const secSnap = await ctx.fsDb.collection('whatsappProviderSecrets').doc('global_config').get();
        const sec = secSnap.exists ? (secSnap.data() || {}) : null;
        if (sec) {
          secrets.metaAccessToken = String(sec.metaAccessToken || '');
          secrets.twilioAuthToken = String(sec.twilioAuthToken || '');
          secrets.customWebhookSecret = String(sec.customWebhookSecret || '');
        }
      } catch {}
    }
    const waSettings = settings.whatsAppSettings && typeof settings.whatsAppSettings === 'object'
      ? settings.whatsAppSettings
      : {};
    return { settings, waSettings, secrets };
  }

  async function saveWhatsAppNotificationToDb(
    ctx: { conn: mysql.Connection | null; fsDb: FirestoreAdminLike | null },
    notif: Record<string, any>
  ) {
    if (ctx.conn) {
      const colSet = await getTableCols(ctx.conn, 'whatsapp_notifications');
      if (colSet.size === 0) return;
      const row = { ...notif, createdOffline: notif.createdOffline ? 1 : 0 };
      await upsertMysqlFiltered(ctx.conn, 'whatsapp_notifications', colSet, row, false, 'id');
    } else if (ctx.fsDb) {
      const ref = ctx.fsDb.collection('whatsAppNotifications').doc(String(notif.id));
      const payload = sanitizePlainForDb(notif);
      await ctx.fsDb.runTransaction(async (tx) => {
        tx.set(ref, payload, { merge: true });
      });
    }
  }

  app.post('/api/erp/whatsapp/config/save', apiRateLimiter, async (req, res) => {
    await runScopedErpQuery(req, res, ['super_admin'], async ({ conn, fsDb, liveUser }) => {
      const incomingWa = req.body?.whatsAppSettings;
      if (!incomingWa || typeof incomingWa !== 'object' || Array.isArray(incomingWa)) {
        throw new RedTeamSecurityError('VALIDATION_FAILED', 'Valid whatsAppSettings configuration object is required.', 400);
      }

      const webhookUrl = String(incomingWa.customWebhookUrl || '').trim();
      if (incomingWa.provider === 'custom_webhook' || webhookUrl.length > 0) {
        const safeCheck = await assertSafeWebhookUrlAsync(webhookUrl);
        if (safeCheck.ok === false) {
          throw new RedTeamSecurityError('UNSAFE_WEBHOOK_URL', safeCheck.error, 400);
        }
      }

      const loaded = await loadServerWhatsAppSettingsAndSecrets({ conn, fsDb });
      const cleanWa = stripWhatsAppSecretsFromSettings({ whatsAppSettings: incomingWa }).whatsAppSettings || {};
      const incomingSecrets = req.body?.secrets && typeof req.body.secrets === 'object' ? req.body.secrets : {};
      const clearFlags = req.body?.clearSecrets && typeof req.body.clearSecrets === 'object' ? req.body.clearSecrets : {};

      const nextSecrets: WhatsAppProviderSecretBundle = {
        metaAccessToken: clearFlags.metaAccessToken
          ? ''
          : typeof incomingSecrets.metaAccessToken === 'string' && incomingSecrets.metaAccessToken.trim()
          ? incomingSecrets.metaAccessToken.trim()
          : loaded.secrets.metaAccessToken,
        twilioAuthToken: clearFlags.twilioAuthToken
          ? ''
          : typeof incomingSecrets.twilioAuthToken === 'string' && incomingSecrets.twilioAuthToken.trim()
          ? incomingSecrets.twilioAuthToken.trim()
          : loaded.secrets.twilioAuthToken,
        customWebhookSecret: clearFlags.customWebhookSecret
          ? ''
          : typeof incomingSecrets.customWebhookSecret === 'string' && incomingSecrets.customWebhookSecret.trim()
          ? incomingSecrets.customWebhookSecret.trim()
          : loaded.secrets.customWebhookSecret,
      };

      const flags = {
        hasMetaAccessToken: Boolean(nextSecrets.metaAccessToken),
        hasTwilioAuthToken: Boolean(nextSecrets.twilioAuthToken),
        hasCustomWebhookSecret: Boolean(nextSecrets.customWebhookSecret),
      };
      const sanitizedWa = { ...cleanWa, ...flags };
      const nowIso = new Date().toISOString();

      if (conn) {
        await conn.beginTransaction();
        try {
          const secCols = await getTableCols(conn, 'whatsapp_provider_secrets');
          if (secCols.size === 0) {
            throw new RedTeamSecurityError(
              'SCHEMA_TABLE_MISSING',
              'Required MySQL table "whatsapp_provider_secrets" does not exist. Run database migrations (migration_010+) first.',
              503
            );
          }
          const [secExist]: any = await conn.query('SELECT `id` FROM `whatsapp_provider_secrets` WHERE `id` = ? LIMIT 1', ['global_config']);
          await upsertMysqlFiltered(
            conn,
            'whatsapp_provider_secrets',
            secCols,
            {
              id: 'global_config',
              ...nextSecrets,
              updatedAt: nowIso,
              updatedBy: liveUser.name || liveUser.username,
            },
            Boolean(secExist?.[0]),
            'id'
          );

          const stCols = await getTableCols(conn, 'store_settings');
          if (stCols.size === 0) {
            throw new RedTeamSecurityError(
              'SCHEMA_TABLE_MISSING',
              'Required MySQL table "store_settings" does not exist. Run database migrations first.',
              503
            );
          }
          if (!stCols.has('settingsJson')) {
            throw new RedTeamSecurityError(
              'SCHEMA_COLUMN_MISSING',
              'MySQL table "store_settings" is missing the "settingsJson" column. Run database migrations (migration_007+) first.',
              503
            );
          }
          const nextSettings = {
            ...loaded.settings,
            whatsAppSettings: cleanWa,
            lastSavedToDbAt: nowIso,
          };
          const [stExist]: any = await conn.query('SELECT `id` FROM `store_settings` WHERE `id` = ? LIMIT 1', ['global_config']);
          await upsertMysqlFiltered(
            conn,
            'store_settings',
            stCols,
            {
              id: 'global_config',
              settingsJson: nextSettings,
              updatedAt: nowIso,
            },
            Boolean(stExist?.[0]),
            'id'
          );
          await conn.commit();
        } catch (err) {
          try { await conn.rollback(); } catch {}
          throw err;
        }
      } else if (fsDb) {
        const secRef = fsDb.collection('whatsappProviderSecrets').doc('global_config');
        const setRef = fsDb.collection('storeSettings').doc('global_config');
        await fsDb.runTransaction(async (tx) => {
          tx.set(secRef, {
            id: 'global_config',
            ...nextSecrets,
            updatedAt: nowIso,
            updatedBy: liveUser.name || liveUser.username,
          }, { merge: true });
          tx.set(setRef, {
            whatsAppSettings: cleanWa,
            lastSavedToDbAt: nowIso,
            updatedAt: nowIso,
          }, { merge: true });
        });
      }

      return { whatsAppSettings: sanitizedWa, updatedAt: nowIso };
    });
  });

  app.post('/api/erp/whatsapp/send', apiRateLimiter, async (req, res) => {
    const allowed = [
      'super_admin', 'branch_admin', 'store_manager', 'cashier',
      'accountant', 'wholesale_manager', 'tailor_master', 'staff',
    ];
    await runScopedErpQuery(req, res, allowed, async ({ conn, fsDb, liveUser, scope }) => {
      const { waSettings, secrets } = await loadServerWhatsAppSettingsAndSecrets({ conn, fsDb });
      const phoneNumber = String(req.body?.phoneNumber || '').trim();
      const customerName = String(req.body?.customerName || 'Customer').trim().slice(0, 150);
      const messageText = String(req.body?.messageText || '').trim();
      const type = String(req.body?.type || 'manual_message').slice(0, 48);
      const bypassQuietHours = Boolean(req.body?.bypassQuietHours);
      const createdOffline = Boolean(req.body?.createdOffline);

      if (waSettings.enabled === false) {
        throw new RedTeamSecurityError(
          'WHATSAPP_DISABLED',
          'WhatsApp automation engine is disabled in Settings -> WhatsApp.',
          409
        );
      }

      if (!phoneNumber || !messageText) {
        throw new RedTeamSecurityError('VALIDATION_FAILED', 'Recipient phoneNumber and messageText are required.', 400);
      }

      if (!bypassQuietHours && isWithinQuietHours(waSettings)) {
        throw new RedTeamSecurityError(
          'WHATSAPP_QUIET_HOURS',
          `Automated dispatch paused during configured quiet hours (${waSettings.quietHoursStart || '21:30'} - ${waSettings.quietHoursEnd || '08:30'}).`,
          429
        );
      }

      const maxPerMin = Number(waSettings.maxMessagesPerMinute ?? waSettings.rateLimitPerMinute ?? 25);
      if (!checkWhatsAppThrottle(liveUser.id, maxPerMin)) {
        throw new RedTeamSecurityError(
          'WHATSAPP_RATE_LIMITED',
          'WhatsApp dispatch rate limit reached. Wait a moment before sending more messages.',
          429
        );
      }

      const dispatchResult = await dispatchViaWhatsAppProvider({
        settings: waSettings,
        secrets,
        phoneNumber,
        customerName,
        messageText,
        metadata: {
          type,
          customerId: req.body?.customerId,
          supplierId: req.body?.supplierId,
          referenceId: req.body?.referenceId,
        },
      });

      const branch = scope.effectiveBranch || String(req.body?.locationId || liveUser.assignedLocationId || '').trim() || undefined;
      const nowIso = new Date().toISOString();
      const notifId = `wa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const notification = {
        id: notifId,
        ...(branch && branch !== 'all' ? { locationId: branch } : {}),
        ...(req.body?.customerId ? { customerId: String(req.body.customerId) } : {}),
        ...(req.body?.supplierId ? { supplierId: String(req.body.supplierId) } : {}),
        customerName,
        phoneNumber: dispatchResult.normalizedPhone || normalizeWhatsAppPhone(phoneNumber, waSettings.defaultCountryCode),
        type,
        status: dispatchResult.ok ? 'sent' : 'failed',
        provider: dispatchResult.provider,
        externalMessageId: dispatchResult.externalMessageId || (req.body?.referenceId ? String(req.body.referenceId) : undefined),
        referenceId: req.body?.referenceId ? String(req.body.referenceId) : undefined,
        campaignId: req.body?.campaignId ? String(req.body.campaignId) : undefined,
        crmRuleId: req.body?.crmRuleId ? String(req.body.crmRuleId) : undefined,
        templateKey: req.body?.templateKey ? String(req.body.templateKey) : undefined,
        messageText,
        errorMessage: dispatchResult.errorMessage,
        waLinkUrl: dispatchResult.waLinkUrl,
        sentBy: String(req.body?.sentBy || liveUser.name || liveUser.username),
        sentAt: nowIso,
        createdOffline,
      };

      await saveWhatsAppNotificationToDb({ conn, fsDb }, notification);
      return { notification, dispatchResult };
    });
  });

  app.post('/api/erp/whatsapp/test', apiRateLimiter, async (req, res) => {
    await runScopedErpQuery(req, res, ['super_admin', 'branch_admin', 'store_manager'], async ({ conn, fsDb, liveUser }) => {
      const phoneNumber = String(req.body?.phoneNumber || '').trim();
      const messageText = String(req.body?.messageText || 'Test WhatsApp connectivity check from Textile ERP.').trim();
      if (!phoneNumber) {
        throw new RedTeamSecurityError('VALIDATION_FAILED', 'Test phone number is required.', 400);
      }
      const loaded = await loadServerWhatsAppSettingsAndSecrets({ conn, fsDb });
      const overrideWa = req.body?.whatsAppSettings && typeof req.body.whatsAppSettings === 'object'
        ? { ...loaded.waSettings, ...stripWhatsAppSecretsFromSettings({ whatsAppSettings: req.body.whatsAppSettings }).whatsAppSettings }
        : loaded.waSettings;
      const overrideSecrets: WhatsAppProviderSecretBundle = {
        metaAccessToken: String(req.body?.secrets?.metaAccessToken || loaded.secrets.metaAccessToken || ''),
        twilioAuthToken: String(req.body?.secrets?.twilioAuthToken || loaded.secrets.twilioAuthToken || ''),
        customWebhookSecret: String(req.body?.secrets?.customWebhookSecret || loaded.secrets.customWebhookSecret || ''),
      };

      const dispatchResult = await dispatchViaWhatsAppProvider({
        settings: overrideWa,
        secrets: overrideSecrets,
        phoneNumber,
        customerName: 'Test Recipient',
        messageText,
        metadata: { type: 'test_message' },
      });

      const notif = {
        id: `wa_test_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        customerName: 'Gateway Test',
        phoneNumber: dispatchResult.normalizedPhone || phoneNumber,
        type: 'test_message',
        status: dispatchResult.ok ? 'sent' : 'failed',
        provider: dispatchResult.provider,
        externalMessageId: dispatchResult.externalMessageId,
        messageText,
        errorMessage: dispatchResult.errorMessage,
        waLinkUrl: dispatchResult.waLinkUrl,
        sentBy: liveUser.name || liveUser.username,
        sentAt: new Date().toISOString(),
        createdOffline: false,
      };
      await saveWhatsAppNotificationToDb({ conn, fsDb }, notif);
      return { notification: notif, dispatchResult };
    });
  });

  app.post('/api/erp/whatsapp/campaign/launch', apiRateLimiter, async (req, res) => {
    await runScopedErpQuery(req, res, ['super_admin', 'branch_admin', 'store_manager'], async ({ conn, fsDb, liveUser, scope }) => {
      const { settings, waSettings, secrets } = await loadServerWhatsAppSettingsAndSecrets({ conn, fsDb });
      if (waSettings.enabled === false) {
        throw new RedTeamSecurityError(
          'WHATSAPP_DISABLED',
          'WhatsApp automation engine is disabled in Settings -> WhatsApp.',
          409
        );
      }

      const campaignName = String(req.body?.name || '').trim().slice(0, 200);
      const messageTemplate = String(req.body?.messageTemplate || '').trim();
      const audienceSegment = String(req.body?.audienceSegment || 'all').slice(0, 48);
      const audienceFilterCity = req.body?.audienceFilterCity ? String(req.body.audienceFilterCity).slice(0, 128) : undefined;
      const recipients: any[] = Array.isArray(req.body?.recipients) ? req.body.recipients : [];
      const ignoreQuietHours = Boolean(req.body?.ignoreQuietHours);

      if (!campaignName || !messageTemplate || recipients.length === 0) {
        throw new RedTeamSecurityError('VALIDATION_FAILED', 'Campaign name, messageTemplate, and at least one recipient are required.', 400);
      }

      if (!ignoreQuietHours && isWithinQuietHours(waSettings)) {
        throw new RedTeamSecurityError(
          'WHATSAPP_QUIET_HOURS',
          `Campaign dispatch paused during quiet hours (${waSettings.quietHoursStart || '21:30'} - ${waSettings.quietHoursEnd || '08:30'}). Toggle override or try outside quiet hours.`,
          429
        );
      }

      const maxPerMin = Number(waSettings.maxMessagesPerMinute ?? waSettings.rateLimitPerMinute ?? 25);
      const maxBatch = Math.max(1, Math.min(200, Number(waSettings.maxCampaignBatchSize || 50)));
      const sliced = recipients.slice(0, maxBatch);
      const campaignId = `wacamp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const branch = scope.effectiveBranch || (liveUser.assignedLocationId !== 'all' ? liveUser.assignedLocationId : undefined);
      const storeName = String(settings.businessName || settings.storeName || 'Our Store');
      const currency = String(settings.currencySymbol || '₹');
      const nowIso = new Date().toISOString();

      let sentCount = 0;
      let failedCount = 0;
      const logs: Record<string, any>[] = [];
      const recipientsSummary: Array<{ customerId?: string; name: string; phone: string; status: 'sent' | 'failed' | 'queued_offline'; error?: string }> = [];

      for (const rec of sliced) {
        const phone = String(rec?.phone || rec?.phoneNumber || '').trim();
        const name = String(rec?.name || rec?.customerName || 'Customer').trim();
        if (!phone) continue;

        if (!checkWhatsAppThrottle(`camp:${liveUser.id}`, maxPerMin)) {
          failedCount += 1;
          recipientsSummary.push({
            customerId: rec?.customerId || rec?.id,
            name,
            phone,
            status: 'failed',
            error: `Rate limit exceeded (${maxPerMin}/min). Try again in a minute.`,
          });
          continue;
        }

        const rendered = interpolateWhatsAppTemplate(messageTemplate, {
          customerName: name,
          storeName,
          city: String(rec?.city || ''),
          loyaltyPoints: String(rec?.loyaltyPoints ?? 0),
          outstandingAmount: `${currency}${Number(rec?.outstandingAmount || 0).toFixed(2)}`,
          promoCode: String(req.body?.promoCode || 'VIP10'),
          offerText: String(req.body?.offerText || 'New arrivals in store!'),
        });

        const dispatchRes = await dispatchViaWhatsAppProvider({
          settings: waSettings,
          secrets,
          phoneNumber: phone,
          customerName: name,
          messageText: rendered,
          metadata: { campaignId, type: 'marketing_campaign' },
        });

        const status = dispatchRes.ok ? 'sent' : 'failed';
        if (dispatchRes.ok) sentCount += 1;
        else failedCount += 1;

        const notif = {
          id: `wa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          ...(branch ? { locationId: branch } : {}),
          ...(rec?.customerId || rec?.id ? { customerId: String(rec.customerId || rec.id) } : {}),
          customerName: name,
          phoneNumber: dispatchRes.normalizedPhone || phone,
          type: 'marketing_campaign',
          status,
          provider: dispatchRes.provider,
          externalMessageId: dispatchRes.externalMessageId,
          campaignId,
          templateKey: req.body?.templateKey ? String(req.body.templateKey) : undefined,
          messageText: rendered,
          errorMessage: dispatchRes.errorMessage,
          waLinkUrl: dispatchRes.waLinkUrl,
          sentBy: liveUser.name || liveUser.username,
          sentAt: new Date().toISOString(),
          createdOffline: false,
        };
        await saveWhatsAppNotificationToDb({ conn, fsDb }, notif);
        logs.push(notif);
        recipientsSummary.push({
          customerId: rec?.customerId || rec?.id,
          name,
          phone: notif.phoneNumber,
          status,
          ...(dispatchRes.errorMessage ? { error: dispatchRes.errorMessage } : {}),
        });
      }

      const campaign = {
        id: campaignId,
        name: campaignName,
        ...(branch ? { locationId: branch } : {}),
        ...(req.body?.templateKey ? { templateKey: String(req.body.templateKey) } : {}),
        messageTemplate,
        audienceSegment,
        ...(audienceFilterCity ? { audienceFilterCity } : {}),
        recipientCount: sliced.length,
        sentCount,
        failedCount,
        queuedOfflineCount: 0,
        status: failedCount === 0 ? 'completed' : sentCount > 0 ? 'partial' : 'failed',
        provider: waSettings.provider || 'wa_link',
        createdAt: nowIso,
        completedAt: new Date().toISOString(),
        createdBy: liveUser.name || liveUser.username,
        recipientsSummary,
      };

      if (conn) {
        const colSet = await getTableCols(conn, 'whatsapp_campaigns');
        if (colSet.size > 0) {
          await upsertMysqlFiltered(conn, 'whatsapp_campaigns', colSet, campaign, false, 'id');
        }
      } else if (fsDb) {
        const campRef = fsDb.collection('whatsAppCampaigns').doc(campaignId);
        const payload = sanitizePlainForDb(campaign);
        await fsDb.runTransaction(async (tx) => {
          tx.set(campRef, payload, { merge: true });
        });
      }

      return { campaign, notifications: logs };
    });
  });

  app.post('/api/erp/whatsapp/crm/run', apiRateLimiter, async (req, res) => {
    await runScopedErpQuery(req, res, ['super_admin', 'branch_admin', 'store_manager', 'accountant'], async ({ conn, fsDb, liveUser, scope }) => {
      const { waSettings, secrets } = await loadServerWhatsAppSettingsAndSecrets({ conn, fsDb });
      if (waSettings.enabled === false) {
        throw new RedTeamSecurityError(
          'WHATSAPP_DISABLED',
          'WhatsApp automation engine is disabled in Settings -> WhatsApp.',
          409
        );
      }

      const ignoreQuietHours = Boolean(req.body?.ignoreQuietHours);
      if (!ignoreQuietHours && isWithinQuietHours(waSettings)) {
        throw new RedTeamSecurityError(
          'WHATSAPP_QUIET_HOURS',
          `Automated CRM dispatch paused during quiet hours (${waSettings.quietHoursStart || '21:30'} - ${waSettings.quietHoursEnd || '08:30'}).`,
          429
        );
      }

      const candidates: any[] = Array.isArray(req.body?.candidates) ? req.body.candidates.slice(0, 150) : [];
      const branch = scope.effectiveBranch || (liveUser.assignedLocationId !== 'all' ? liveUser.assignedLocationId : undefined);
      const nowMs = Date.now();
      const nowIso = new Date().toISOString();

      // Load recent CRM notifications for cooldown deduplication
      let recentNotifs: Record<string, any>[] = [];
      if (conn) {
        try {
          const [rows]: any = await conn.query(
            'SELECT `crmRuleId`, `customerId`, `supplierId`, `phoneNumber`, `sentAt` FROM `whatsapp_notifications` WHERE `crmRuleId` IS NOT NULL ORDER BY `sentAt` DESC LIMIT 500'
          );
          recentNotifs = Array.isArray(rows) ? rows : [];
        } catch {}
      } else if (fsDb) {
        try {
          const snap = await fsDb.collection('whatsAppNotifications').limit(500).get();
          recentNotifs = (snap.docs || []).map((d: any) => d.data());
        } catch {}
      }

      const maxPerMin = Number(waSettings.maxMessagesPerMinute ?? waSettings.rateLimitPerMinute ?? 25);
      let dispatchedCount = 0;
      let skippedCooldownCount = 0;
      let failedCount = 0;
      const notifications: Record<string, any>[] = [];
      const ruleHitCounts = new Map<string, number>();

      for (const c of candidates) {
        const ruleId = String(c?.ruleId || '').trim();
        const phone = String(c?.phoneNumber || '').trim();
        const customerName = String(c?.customerName || 'Customer').trim();
        const messageText = String(c?.messageText || '').trim();
        const cooldownHours =
          c?.cooldownHours !== undefined && Number.isFinite(Number(c.cooldownHours)) && Number(c.cooldownHours) > 0
            ? Number(c.cooldownHours)
            : Math.max(1, Number(c?.cooldownDays || 1)) * 24;
        if (!ruleId || !phone || !messageText) continue;

        const normPhone = normalizeWhatsAppPhone(phone, waSettings.defaultCountryCode);
        const cooldownMs = cooldownHours * 3_600_000;
        const alreadySentRecently = recentNotifs.some((n) => {
          if (String(n.crmRuleId || '') !== ruleId) return false;
          const sameRecipient =
            (c.customerId && String(n.customerId || '') === String(c.customerId)) ||
            (c.supplierId && String(n.supplierId || '') === String(c.supplierId)) ||
            (normPhone && normalizeWhatsAppPhone(String(n.phoneNumber || ''), waSettings.defaultCountryCode) === normPhone);
          if (!sameRecipient) return false;
          const sentMs = new Date(String(n.sentAt || 0)).getTime();
          return Number.isFinite(sentMs) && nowMs - sentMs < cooldownMs;
        });

        if (alreadySentRecently) {
          skippedCooldownCount += 1;
          continue;
        }

        if (!checkWhatsAppThrottle(`crm:${liveUser.id}`, maxPerMin)) {
          failedCount += 1;
          continue;
        }

        const dispatchRes = await dispatchViaWhatsAppProvider({
          settings: waSettings,
          secrets,
          phoneNumber: phone,
          customerName,
          messageText,
          metadata: { crmRuleId: ruleId, type: 'crm_alert', referenceId: c?.referenceId },
        });

        if (dispatchRes.ok) dispatchedCount += 1;
        else failedCount += 1;
        ruleHitCounts.set(ruleId, (ruleHitCounts.get(ruleId) || 0) + (dispatchRes.ok ? 1 : 0));

        const notif = {
          id: `wa_crm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          ...(branch ? { locationId: branch } : {}),
          ...(c?.customerId ? { customerId: String(c.customerId) } : {}),
          ...(c?.supplierId ? { supplierId: String(c.supplierId) } : {}),
          customerName,
          phoneNumber: dispatchRes.normalizedPhone || normPhone || phone,
          type: 'crm_alert',
          status: dispatchRes.ok ? 'sent' : 'failed',
          provider: dispatchRes.provider,
          externalMessageId: dispatchRes.externalMessageId || (c?.referenceId ? String(c.referenceId) : undefined),
          crmRuleId: ruleId,
          templateKey: c?.templateKey ? String(c.templateKey) : undefined,
          messageText,
          errorMessage: dispatchRes.errorMessage,
          waLinkUrl: dispatchRes.waLinkUrl,
          sentBy: liveUser.name || liveUser.username,
          sentAt: nowIso,
          createdOffline: false,
        };
        await saveWhatsAppNotificationToDb({ conn, fsDb }, notif);
        notifications.push(notif);
        recentNotifs.unshift(notif);
      }

      // Persist rule run counters
      for (const [rId, count] of ruleHitCounts.entries()) {
        if (conn) {
          try {
            await conn.query(
              'UPDATE `whatsapp_crm_rules` SET `lastRunAt` = ?, `lastDispatchedCount` = ?, `updatedAt` = ? WHERE `id` = ?',
              [nowIso, count, nowIso, rId]
            );
          } catch {}
        } else if (fsDb) {
          try {
            const ruleRef = fsDb.collection('whatsAppCrmRules').doc(rId);
            await fsDb.runTransaction(async (tx) => {
              tx.set(ruleRef, {
                lastRunAt: nowIso,
                lastDispatchedCount: count,
                updatedAt: nowIso,
              }, { merge: true });
            });
          } catch {}
        }
      }

      return {
        dispatchedCount,
        skippedCooldownCount,
        failedCount,
        notifications,
        ranAt: nowIso,
      };
    });
  });

  // ============================================================================
  // V19 MANAGEMENT INTELLIGENCE & RETAIL/WHOLESALE ANALYTICS (MYSQL + FIRESTORE PARITY)
  // ============================================================================
  const ANALYTICS_ALLOWED_ROLES = [
    'super_admin',
    'branch_admin',
    'store_manager',
    'accountant',
    'auditor',
    'wholesale_manager',
    'inventory_manager',
    'cashier',
    'cutting_master',
    'tailor_master',
  ] as const;

  const ANALYTICS_CHANNELS = new Set<string>(['ALL', 'RETAIL', 'WHOLESALE', 'UNKNOWN']);

  const ANALYTICS_MAX_SAFETY_ROWS = 250000;
  const ANALYTICS_MYSQL_PAGE_SIZE = 2000;
  const ANALYTICS_FIRESTORE_PAGE_SIZE = 1000;

  const queryAllMysqlRowsPaged = async (
    conn: mysql.Connection,
    table: string,
    opts: { whereSql?: string; params?: any[]; orderBySql?: string; pageSize?: number; maxSafetyRows?: number } = {}
  ): Promise<{ rows: Record<string, any>[]; truncated: boolean }> => {
    const pageSize = Math.min(Math.max(100, Number(opts.pageSize || ANALYTICS_MYSQL_PAGE_SIZE)), 5000);
    const maxSafety = Math.max(pageSize, Number(opts.maxSafetyRows || ANALYTICS_MAX_SAFETY_ROWS));
    const where = opts.whereSql ? `WHERE ${opts.whereSql}` : '';
    const order = opts.orderBySql ? `ORDER BY ${opts.orderBySql}` : 'ORDER BY `id` ASC';
    const all: Record<string, any>[] = [];
    let offset = 0;
    try {
      while (all.length < maxSafety) {
        const remaining = maxSafety - all.length;
        const take = Math.min(pageSize, remaining);
        const [rows]: any = await conn.query(
          `SELECT * FROM \`${table}\` ${where} ${order} LIMIT ? OFFSET ?`,
          [...(opts.params || []), take, offset]
        );
        const batch = Array.isArray(rows) ? rows.map(parseRowJsonFields) : [];
        all.push(...batch);
        if (batch.length < take) {
          return { rows: all, truncated: false };
        }
        offset += batch.length;
      }
      // Check if at least one more row exists beyond safety ceiling
      const [probe]: any = await conn.query(
        `SELECT 1 AS moreFlag FROM \`${table}\` ${where} ${order} LIMIT 1 OFFSET ?`,
        [...(opts.params || []), offset]
      );
      return { rows: all, truncated: Array.isArray(probe) && probe.length > 0 };
    } catch (err: any) {
      if (err?.code === 'ER_NO_SUCH_TABLE') {
        return { rows: [], truncated: false };
      }
      throw err;
    }
  };

  const queryAllFirestoreDocsPaged = async (
    fsDb: FirestoreAdminLike,
    collection: string,
    filters: Array<{ field: string; op: string; value: any }>,
    opts: { pageSize?: number; maxSafetyDocs?: number } = {}
  ): Promise<{ rows: Record<string, any>[]; truncated: boolean }> => {
    const pageSize = Math.min(Math.max(50, Number(opts.pageSize || ANALYTICS_FIRESTORE_PAGE_SIZE)), 1000);
    const maxSafety = Math.max(pageSize, Number(opts.maxSafetyDocs || ANALYTICS_MAX_SAFETY_ROWS));
    const all: Record<string, any>[] = [];
    let cursorDoc: any = undefined;
    try {
      while (all.length < maxSafety) {
        const batch = await queryFirestoreNextBatch(fsDb, collection, filters, pageSize, cursorDoc);
        all.push(...batch.docs);
        if (!batch.hasMore || !batch.rawLastDoc) {
          return { rows: all, truncated: false };
        }
        cursorDoc = batch.rawLastDoc;
      }
      // Probe for one more doc beyond safety cap so we never silently report incomplete totals
      const probe = await queryFirestoreNextBatch(fsDb, collection, filters, 1, cursorDoc);
      return { rows: all, truncated: probe.docs.length > 0 };
    } catch {
      return { rows: all, truncated: true };
    }
  };

  const fetchAllFirestoreJournalLinesPaged = async (
    fsDb: FirestoreAdminLike,
    entryIds: string[]
  ): Promise<{ rows: Record<string, any>[]; truncated: boolean }> => {
    const idSet = new Set(entryIds);
    const chunks: string[][] = [];
    for (let i = 0; i < entryIds.length; i += 30) {
      chunks.push(entryIds.slice(i, i + 30));
    }
    const allLines: Record<string, any>[] = [];
    let truncated = false;
    // Process ALL chunks in bounded concurrency waves of 10 (never dropping entries past 1,200!)
    for (let w = 0; w < chunks.length; w += 10) {
      const wave = chunks.slice(w, w + 10);
      const results = await Promise.all(
        wave.map((chunk) =>
          queryAllFirestoreDocsPaged(
            fsDb,
            'journalLines',
            [{ field: 'journalEntryId', op: 'in', value: chunk }],
            { pageSize: 500, maxSafetyDocs: 20000 }
          )
        )
      );
      for (const r of results) {
        if (r.truncated) truncated = true;
        for (const l of r.rows) {
          if (idSet.has(String(l.journalEntryId))) allLines.push(l);
        }
      }
    }
    return { rows: allLines, truncated };
  };

  const parseIntelligenceFilterDates = (body: any): { fromDate: string; toDate: string; prevFrom: string } => {
    const today = new Date().toISOString().slice(0, 10);
    const defaultFrom = `${today.slice(0, 7)}-01`;
    const rawFrom = String(body?.fromDate || defaultFrom).trim().slice(0, 10);
    const rawTo = String(body?.toDate || today).trim().slice(0, 10);
    const fromDate = /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : defaultFrom;
    const toDate = /^\d{4}-\d{2}-\d{2}$/.test(rawTo) ? rawTo : today;
    const fMs = new Date(`${fromDate}T00:00:00Z`).getTime();
    const tMs = new Date(`${toDate}T00:00:00Z`).getTime();
    const orderedFrom = fMs <= tMs ? fromDate : toDate;
    const orderedTo = fMs <= tMs ? toDate : fromDate;
    const spanDays = Math.max(
      1,
      Math.floor((new Date(`${orderedTo}T00:00:00Z`).getTime() - new Date(`${orderedFrom}T00:00:00Z`).getTime()) / 86400000) + 1
    );
    const prevFrom = new Date(new Date(`${orderedFrom}T00:00:00Z`).getTime() - spanDays * 86400000)
      .toISOString()
      .slice(0, 10);
    return { fromDate: orderedFrom, toDate: orderedTo, prevFrom };
  };

  app.post('/api/erp/analytics/intelligence', apiRateLimiter, async (req, res) => {
    await runScopedErpQuery(req, res, ANALYTICS_ALLOWED_ROLES, async ({ conn, fsDb, liveUser, scope }) => {
      if ('error' in scope) return {};
      const body = req.body || {};
      const rawChannel = String(body.channel || 'ALL').trim().toUpperCase();
      if (!ANALYTICS_CHANNELS.has(rawChannel)) {
        res.status(400);
        return {
          success: false,
          code: 'INVALID_ANALYTICS_CHANNEL',
          error: `Invalid channel "${rawChannel}". Allowed values: ALL, RETAIL, WHOLESALE, UNKNOWN.`,
        };
      }
      const channel = rawChannel as AnalyticsChannelFilter;
      const { fromDate, toDate, prevFrom } = parseIntelligenceFilterDates(body);
      const perms = resolveIntelligencePermissions(liveUser.role);
      const authorizedBranchId =
        liveUser.role === 'super_admin' ||
        (liveUser.isDummyAdmin === true && liveUser.assignedLocationId === 'all') ||
        (['accountant', 'auditor', 'wholesale_manager', 'inventory_manager'].includes(liveUser.role) &&
          liveUser.assignedLocationId === 'all')
          ? ''
          : String(liveUser.assignedLocationId || '').trim();
      const rawEffectiveBranch = scope.effectiveBranch || authorizedBranchId || '';
      const effectiveBranch = rawEffectiveBranch === 'all' ? '' : rawEffectiveBranch;

      let dataset: Record<string, any> = {
        sales: [],
        returns: [],
        fabrics: [],
        customers: [],
        customerCreditAccounts: [],
        suppliers: [],
        supplierInvoices: [],
        bankAccounts: [],
        cashTransactions: [],
        posShifts: [],
        locations: [],
        journalEntries: [],
        journalLines: [],
        cheques: [],
        storeSettings: null,
      };
      const truncatedCollections: string[] = [];
      const track = (name: string, r: { rows: Record<string, any>[]; truncated: boolean }) => {
        if (r.truncated) truncatedCollections.push(name);
        return r.rows;
      };
      const emptyRes = { rows: [] as Record<string, any>[], truncated: false };

      if (conn) {
        const locWhere = effectiveBranch ? '`locationId` = ?' : '';
        const locParams = effectiveBranch ? [effectiveBranch] : [];
        const sharedLocWhere = effectiveBranch
          ? "(`locationId` = ? OR `locationId` IS NULL OR `locationId` = '' OR `locationId` = 'all')"
          : '';
        const sharedLocParams = effectiveBranch ? [effectiveBranch] : [];
        const saleWhereParts: string[] = ['LEFT(`date`, 10) >= ?', 'LEFT(`date`, 10) <= ?'];
        const saleParams: any[] = [prevFrom, toDate];
        const cashWhereParts: string[] = [
          "LEFT(COALESCE(NULLIF(`date`, ''), `timestamp`), 10) >= ?",
          "LEFT(COALESCE(NULLIF(`date`, ''), `timestamp`), 10) <= ?",
        ];
        const cashParams: any[] = [prevFrom, toDate];
        if (effectiveBranch) {
          saleWhereParts.push('`locationId` = ?');
          saleParams.push(effectiveBranch);
          cashWhereParts.push('`locationId` = ?');
          cashParams.push(effectiveBranch);
        }
        const [
          salesR,
          returnsR,
          fabricsR,
          locationsR,
          customersR,
          creditAccountsR,
          suppliersR,
          supplierInvoicesR,
          bankAccountsR,
          cashTransactionsR,
          posShiftsR,
          journalEntriesR,
          chequesR,
          settingsR,
        ] = await Promise.all([
          perms.canViewSales || perms.canViewInventory
            ? queryAllMysqlRowsPaged(conn, 'sales', { whereSql: saleWhereParts.join(' AND '), params: saleParams, orderBySql: '`date` DESC, `id` ASC' })
            : Promise.resolve(emptyRes),
          perms.canViewSales
            ? queryAllMysqlRowsPaged(conn, 'returns', { whereSql: saleWhereParts.join(' AND '), params: saleParams, orderBySql: '`date` DESC, `id` ASC' })
            : Promise.resolve(emptyRes),
          queryAllMysqlRowsPaged(conn, 'fabrics', { orderBySql: '`id` ASC' }),
          queryAllMysqlRowsPaged(conn, 'locations', { orderBySql: '`id` ASC', pageSize: 200 }),
          perms.canViewCustomerPii || perms.canViewWholesaleCredit
            ? queryAllMysqlRowsPaged(conn, 'customers', { orderBySql: '`id` ASC' })
            : Promise.resolve(emptyRes),
          perms.canViewWholesaleCredit
            ? queryAllMysqlRowsPaged(conn, 'customer_credit_accounts', { orderBySql: '`customerId` ASC' })
            : Promise.resolve(emptyRes),
          perms.canViewTreasuryAndSuppliers
            ? queryAllMysqlRowsPaged(conn, 'suppliers', { whereSql: sharedLocWhere || undefined, params: sharedLocParams, orderBySql: '`id` ASC' })
            : Promise.resolve(emptyRes),
          perms.canViewTreasuryAndSuppliers
            ? queryAllMysqlRowsPaged(conn, 'supplier_invoices', { whereSql: locWhere || undefined, params: locParams, orderBySql: '`id` ASC' })
            : Promise.resolve(emptyRes),
          perms.canViewTreasuryAndSuppliers
            ? queryAllMysqlRowsPaged(conn, 'bank_accounts', { whereSql: sharedLocWhere || undefined, params: sharedLocParams, orderBySql: '`id` ASC', pageSize: 200 })
            : Promise.resolve(emptyRes),
          perms.canViewCashPos
            ? queryAllMysqlRowsPaged(conn, 'cash_transactions', { whereSql: cashWhereParts.join(' AND '), params: cashParams, orderBySql: '`date` DESC, `id` ASC' })
            : Promise.resolve(emptyRes),
          perms.canViewCashPos
            ? queryAllMysqlRowsPaged(conn, 'pos_shifts', { whereSql: locWhere || undefined, params: locParams, orderBySql: '`id` ASC' })
            : Promise.resolve(emptyRes),
          perms.canViewAccounting
            ? queryAllMysqlRowsPaged(conn, 'journal_entries', { whereSql: locWhere || undefined, params: locParams, orderBySql: '`postingDate` DESC, `id` ASC' })
            : Promise.resolve(emptyRes),
          perms.canViewTreasuryAndSuppliers || perms.canViewAccounting
            ? queryAllMysqlRowsPaged(conn, 'cheques', { whereSql: locWhere || undefined, params: locParams, orderBySql: '`id` DESC' })
            : Promise.resolve(emptyRes),
          queryAllMysqlRowsPaged(conn, 'store_settings', { whereSql: "`id` IN ('global_config', 'store_main')", pageSize: 10, maxSafetyRows: 10 }),
        ]);

        const journalEntries = track('journalEntries', journalEntriesR);
        let journalLines: Record<string, any>[] = [];
        if (perms.canViewAccounting && journalEntries.length > 0) {
          journalLines = await queryMysqlByIds(
            conn,
            'journal_lines',
            'journalEntryId',
            journalEntries.map((je) => String(je.id))
          );
        }

        const periodSales = track('sales', salesR);
        const periodReturns = track('returns', returnsR);
        // Ensure MySQL returns whose parent sale occurred BEFORE prevFrom still resolve authoritative saleChannel (parity with Firestore)
        if (periodReturns.length > 0) {
          const haveSaleIds = new Set(periodSales.map((s) => String(s?.id || '')));
          const haveInvoices = new Set(
            periodSales.map((s) => String(s?.invoiceNumber || '').trim().toUpperCase()).filter(Boolean)
          );
          const missingSaleIds = Array.from(
            new Set(
              periodReturns
                .map((r) => String(r?.originalSaleId || '').trim())
                .filter((id) => id && !haveSaleIds.has(id))
            )
          );
          const missingInvoices = Array.from(
            new Set(
              periodReturns
                .map((r) => String(r?.originalInvoiceNumber || '').trim().toUpperCase())
                .filter((inv) => inv && !haveInvoices.has(inv))
            )
          );
          const extraParentsById = new Map<string, Record<string, any>>();
          if (missingSaleIds.length > 0) {
            const byId = await queryMysqlByIds(conn, 'sales', 'id', missingSaleIds);
            for (const ps of byId) {
              if (ps?.id && (!effectiveBranch || String(ps.locationId || '') === effectiveBranch)) {
                extraParentsById.set(String(ps.id), ps);
              }
            }
          }
          if (missingInvoices.length > 0) {
            const byInv = await queryMysqlByIds(conn, 'sales', 'invoiceNumber', missingInvoices);
            for (const ps of byInv) {
              if (ps?.id && !haveSaleIds.has(String(ps.id)) && (!effectiveBranch || String(ps.locationId || '') === effectiveBranch)) {
                extraParentsById.set(String(ps.id), ps);
              }
            }
          }
          if (extraParentsById.size > 0) {
            periodSales.push(...extraParentsById.values());
          }
        }

        const rawSettingRow =
          settingsR.rows.find((s) => s.id === 'global_config') ||
          settingsR.rows.find((s) => s.id === 'store_main') ||
          settingsR.rows[0] ||
          null;
        const unwrappedSettings = rawSettingRow
          ? {
              ...(rawSettingRow.settingsJson &&
              typeof rawSettingRow.settingsJson === 'object' &&
              !Array.isArray(rawSettingRow.settingsJson)
                ? rawSettingRow.settingsJson
                : rawSettingRow),
              ...(rawSettingRow.featureModules !== undefined
                ? { featureModules: rawSettingRow.featureModules }
                : {}),
              ...(rawSettingRow.updatedAt !== undefined
                ? { updatedAt: rawSettingRow.updatedAt }
                : {}),
            }
          : null;

        dataset = {
          sales: periodSales,
          returns: periodReturns,
          fabrics: track('fabrics', fabricsR),
          locations: track('locations', locationsR),
          customers: track('customers', customersR),
          customerCreditAccounts: track('customerCreditAccounts', creditAccountsR),
          suppliers: track('suppliers', suppliersR),
          supplierInvoices: track('supplierInvoices', supplierInvoicesR),
          bankAccounts: track('bankAccounts', bankAccountsR).map((b: any) => ({
            ...b,
            balance: toFiniteNum(b.currentBalance ?? b.balance, 0),
            currentBalance: toFiniteNum(b.currentBalance ?? b.balance, 0),
          })),
          cashTransactions: track('cashTransactions', cashTransactionsR),
          posShifts: track('posShifts', posShiftsR),
          journalEntries,
          journalLines,
          cheques: track('cheques', chequesR).map((c: any) => ({
            ...coerceNumericFields(c, ['amount', 'partyAccountDeltaApplied', 'endorsedSupplierDeltaApplied', 'bankBalanceApplied', 'reminderDaysBefore']),
            isThirdPartyEndorsed: Boolean(c.isThirdPartyEndorsed),
            reminderEnabled: Boolean(c.reminderEnabled),
            statusHistory: Array.isArray(c.statusHistory) ? c.statusHistory : [],
          })),
          storeSettings: unwrappedSettings,
        };
      } else if (fsDb) {
        const branchFilter = effectiveBranch ? [{ field: 'locationId', op: '==', value: effectiveBranch }] : [];
        const [
          salesR,
          returnsR,
          fabricsR,
          locationsR,
          customersR,
          creditAccountsR,
          suppliersR,
          supplierInvoicesR,
          bankAccountsR,
          cashTransactionsR,
          posShiftsR,
          journalEntriesR,
          settingsR,
        ] = await Promise.all([
          perms.canViewSales || perms.canViewInventory
            ? queryAllFirestoreDocsPaged(fsDb, 'sales', branchFilter)
            : Promise.resolve(emptyRes),
          perms.canViewSales
            ? queryAllFirestoreDocsPaged(fsDb, 'returns', branchFilter)
            : Promise.resolve(emptyRes),
          queryAllFirestoreDocsPaged(fsDb, 'fabrics', []),
          queryAllFirestoreDocsPaged(fsDb, 'locations', [], { pageSize: 200 }),
          perms.canViewCustomerPii || perms.canViewWholesaleCredit
            ? queryAllFirestoreDocsPaged(fsDb, 'customers', [])
            : Promise.resolve(emptyRes),
          perms.canViewWholesaleCredit
            ? queryAllFirestoreDocsPaged(fsDb, 'customerCreditAccounts', [])
            : Promise.resolve(emptyRes),
          perms.canViewTreasuryAndSuppliers
            ? queryAllFirestoreDocsPaged(fsDb, 'suppliers', branchFilter)
            : Promise.resolve(emptyRes),
          perms.canViewTreasuryAndSuppliers
            ? queryAllFirestoreDocsPaged(fsDb, 'supplierInvoices', branchFilter)
            : Promise.resolve(emptyRes),
          perms.canViewTreasuryAndSuppliers
            ? queryAllFirestoreDocsPaged(fsDb, 'bankAccounts', branchFilter, { pageSize: 200 })
            : Promise.resolve(emptyRes),
          perms.canViewCashPos
            ? queryAllFirestoreDocsPaged(fsDb, 'cashTransactions', branchFilter)
            : Promise.resolve(emptyRes),
          perms.canViewCashPos
            ? queryAllFirestoreDocsPaged(fsDb, 'posShifts', branchFilter)
            : Promise.resolve(emptyRes),
          perms.canViewAccounting
            ? queryAllFirestoreDocsPaged(fsDb, 'journalEntries', branchFilter)
            : Promise.resolve(emptyRes),
          queryAllFirestoreDocsPaged(fsDb, 'storeSettings', [], { pageSize: 50, maxSafetyDocs: 50 }),
        ]);

        const journalEntries = track('journalEntries', journalEntriesR);
        let journalLines: Record<string, any>[] = [];
        if (perms.canViewAccounting && journalEntries.length > 0) {
          const jlRes = await fetchAllFirestoreJournalLinesPaged(
            fsDb,
            journalEntries.map((e) => String(e.id)).filter(Boolean)
          );
          if (jlRes.truncated) truncatedCollections.push('journalLines');
          journalLines = jlRes.rows;
        }

        const globalSettings = settingsR.rows.find((s) => s.id === 'global_config') || settingsR.rows[0] || null;
        dataset = {
          sales: track('sales', salesR),
          returns: track('returns', returnsR),
          fabrics: track('fabrics', fabricsR),
          locations: track('locations', locationsR),
          customers: track('customers', customersR),
          customerCreditAccounts: track('customerCreditAccounts', creditAccountsR),
          suppliers: track('suppliers', suppliersR),
          supplierInvoices: track('supplierInvoices', supplierInvoicesR),
          bankAccounts: track('bankAccounts', bankAccountsR),
          cashTransactions: track('cashTransactions', cashTransactionsR),
          posShifts: track('posShifts', posShiftsR),
          journalEntries,
          journalLines,
          storeSettings: globalSettings,
        };
      }

      const dummySession = resolveDummyAdminFromSettings(dataset.storeSettings, liveUser);
      if (dataset.storeSettings && typeof dataset.storeSettings === 'object') {
        const cleanSettingsCopy = { ...dataset.storeSettings };
        delete cleanSettingsCopy.dummyAdminSettings;
        dataset.storeSettings = cleanSettingsCopy;
      }
      if (dummySession.isDummyAdmin) {
        const pct = dummySession.percentage;
        dataset.sales = (dataset.sales || []).filter((s: any) =>
          isItemVisibleToDummyAdmin(s?.invoiceNumber || s?.id, pct)
        );
        dataset.returns = (dataset.returns || []).filter((r: any) =>
          isItemVisibleToDummyAdmin(r?.returnNumber || r?.originalInvoiceNumber || r?.id, pct)
        );
        dataset.fabrics = (dataset.fabrics || []).filter((f: any) =>
          isItemVisibleToDummyAdmin(f?.code || f?.id || f?.barcode, pct)
        );
        dataset.cashTransactions = (dataset.cashTransactions || []).filter((c: any) =>
          isItemVisibleToDummyAdmin(c?.id || c?.description, pct)
        );
        if (dummySession.maskReportsRevenue !== false) {
          dataset.journalEntries = [];
          dataset.journalLines = [];
          dataset.posShifts = [];
        }
      }

      const completeness = {
        isComplete: truncatedCollections.length === 0,
        truncatedCollections,
        counts: {
          sales: (dataset.sales || []).length,
          returns: (dataset.returns || []).length,
          fabrics: (dataset.fabrics || []).length,
          journalEntries: (dataset.journalEntries || []).length,
          journalLines: (dataset.journalLines || []).length,
        },
      };

      // Compute intelligence using the SINGLE pure shared engine (zero backend divergence)
      const result = computeManagementIntelligence({
        dataset: dataset as any,
        filters: {
          fromDate,
          toDate,
          branchId: effectiveBranch,
          channel,
          category: typeof body.category === 'string' ? body.category.trim().slice(0, 80) : '',
          brand: typeof body.brand === 'string' ? body.brand.trim().slice(0, 80) : '',
          customerId: typeof body.customerId === 'string' ? body.customerId.trim().slice(0, 80) : '',
          productId: typeof body.productId === 'string' ? body.productId.trim().slice(0, 80) : '',
          granularity: ['hourly', 'daily', 'weekly', 'monthly', 'yearly'].includes(body.granularity)
            ? (body.granularity as AnalyticsGranularity)
            : undefined,
          metric: ['sales', 'netSales', 'profit', 'units', 'transactions'].includes(body.metric)
            ? (body.metric as AnalyticsTrendMetric)
            : 'netSales',
          sortBy: ['sales', 'quantity', 'grossProfit', 'marginPercent'].includes(body.sortBy)
            ? (body.sortBy as AnalyticsProductSort)
            : 'sales',
        },
        role: liveUser.role,
        authorizedBranchId,
        completeness,
      });

      if (dummySession.isDummyAdmin) {
        (result as any).meta = {
          ...((result as any).meta || {}),
          isDummyMasked: true,
        };
      }

      return result;
    });
  });

  app.post('/api/erp/analytics/drilldown', apiRateLimiter, async (req, res) => {
    await runScopedErpQuery(req, res, ANALYTICS_ALLOWED_ROLES, async ({ conn, fsDb, liveUser, scope }) => {
      if ('error' in scope) return {};
      const body = req.body || {};
      const type = String(body.type || 'sales').trim().toLowerCase();
      const perms = resolveIntelligencePermissions(liveUser.role);
      const rawChannel = String(body.channel || 'ALL').trim().toUpperCase();
      if (!ANALYTICS_CHANNELS.has(rawChannel)) {
        res.status(400);
        return { success: false, code: 'INVALID_ANALYTICS_CHANNEL', error: 'Invalid channel filter.' };
      }
      const channel = rawChannel as AnalyticsChannelFilter;
      const limit = Math.min(Math.max(1, Number(body.limit || 25)), 100);
      const offset = Math.max(0, Number(body.offset || 0));
      const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
      const variantId = typeof body.variantId === 'string' ? body.variantId.trim() : '';
      const { fromDate, toDate } = parseIntelligenceFilterDates(body);
      const effectiveBranch = scope.effectiveBranch || '';

      // Enforce per-drilldown RBAC
      if (type === 'sales' && !perms.canViewSales) {
        res.status(403);
        return { success: false, code: 'RBAC_FORBIDDEN', error: 'Role cannot drill into sales.' };
      }
      if (type === 'returns' && !perms.canViewSales) {
        res.status(403);
        return { success: false, code: 'RBAC_FORBIDDEN', error: 'Role cannot drill into returns.' };
      }
      if (type === 'suppliers' && !perms.canViewTreasuryAndSuppliers) {
        res.status(403);
        return { success: false, code: 'RBAC_FORBIDDEN', error: 'Role cannot view supplier financials.' };
      }
      if (type === 'journal' && !perms.canViewAccounting) {
        res.status(403);
        return { success: false, code: 'RBAC_FORBIDDEN', error: 'Role cannot view GL journal entries.' };
      }
      if (type === 'customers' && !perms.canViewCustomerPii) {
        res.status(403);
        return { success: false, code: 'RBAC_FORBIDDEN', error: 'Role cannot view customer details.' };
      }
      if (type === 'cash' && !perms.canViewCashPos) {
        res.status(403);
        return { success: false, code: 'RBAC_FORBIDDEN', error: 'Role cannot view cash transactions.' };
      }
      if (type === 'inventory' && !perms.canViewInventory) {
        res.status(403);
        return { success: false, code: 'RBAC_FORBIDDEN', error: 'Role cannot view inventory drill-down.' };
      }

      const branchFilter = effectiveBranch ? [{ field: 'locationId', op: '==', value: effectiveBranch }] : [];

      let drilldownSettings: Record<string, any> | null = null;
      if (conn) {
        try {
          const [sRows]: any = await conn.query(
            'SELECT * FROM `store_settings` WHERE `id` IN (?, ?) LIMIT 2',
            ['global_config', 'store_main']
          );
          const list = Array.isArray(sRows) ? sRows.map(parseRowJsonFields) : [];
          const chosen = list.find((r) => r.id === 'global_config') || list.find((r) => r.id === 'store_main') || list[0];
          if (chosen) {
            drilldownSettings =
              chosen.settingsJson && typeof chosen.settingsJson === 'object' && !Array.isArray(chosen.settingsJson)
                ? chosen.settingsJson
                : chosen;
          }
        } catch (err: any) {
          if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
        }
      } else if (fsDb) {
        const snap = await fsDb.collection('storeSettings').doc('global_config').get();
        drilldownSettings = snap.exists ? (snap.data() || null) : null;
      }
      const dummySession = resolveDummyAdminFromSettings(drilldownSettings, liveUser);
      const maskedFlag = dummySession.isDummyAdmin ? { isDummyMasked: true } : {};

      if (type === 'sales') {
        const salesRes = conn
          ? await queryAllMysqlRowsPaged(conn, 'sales', {
              whereSql: [
                'LEFT(`date`, 10) >= ?',
                'LEFT(`date`, 10) <= ?',
                ...(effectiveBranch ? ['`locationId` = ?'] : []),
              ].join(' AND '),
              params: [fromDate, toDate, ...(effectiveBranch ? [effectiveBranch] : [])],
              orderBySql: '`date` DESC, `id` ASC',
            })
          : fsDb
          ? await queryAllFirestoreDocsPaged(fsDb, 'sales', branchFilter)
          : { rows: [], truncated: false };
        const customerIdFilter = typeof body.customerId === 'string' ? body.customerId.trim() : '';

        const filtered = salesRes.rows.filter((s) => {
          if (!s || isSaleVoided(s)) return false;
          if (dummySession.isDummyAdmin && !isItemVisibleToDummyAdmin(s.invoiceNumber || s.id, dummySession.percentage)) {
            return false;
          }
          const dk = String(s.date || '').slice(0, 10);
          if (!dk || dk < fromDate || dk > toDate) return false;
          if (effectiveBranch && String(s.locationId || '') !== effectiveBranch) return false;
          if (customerIdFilter && String(s.customerId || '') !== customerIdFilter) return false;
          const ch = normalizeStoredSaleChannel(s.saleChannel);
          if (channel !== 'ALL' && ch !== channel) return false;
          if (productId) {
            let items: any[] = [];
            try {
              items = Array.isArray(s.items) ? s.items : typeof s.items === 'string' ? JSON.parse(s.items || '[]') : [];
            } catch {
              items = [];
            }
            const matched = items.some((it: any) => {
              const fMatch = String(it?.fabricId || it?.fabric?.id || '') === productId;
              if (!fMatch) return false;
              if (variantId && String(it?.selectedVariantId || '') !== variantId) return false;
              return true;
            });
            if (!matched) return false;
          }
          return true;
        });

        let sumGross = 0;
        let sumDiscounts = 0;
        let sumCogs = 0;
        for (const s of filtered) {
          const gross = Number(s.subtotal || s.grandTotal || 0);
          const disc = Number(s.discountTotal || 0) + Number(s.loyaltyDiscount || 0);
          const cogs = Number(s.costOfGoodsSold || 0);
          sumGross = roundMoney(sumGross + gross);
          sumDiscounts = roundMoney(sumDiscounts + disc);
          sumCogs = roundMoney(sumCogs + cogs);
        }
        const sumNet = roundMoney(Math.max(0, sumGross - sumDiscounts));
        const sumProfit = roundMoney(sumNet - sumCogs);

        const paged = filtered.slice(offset, offset + limit).map((s) => {
          const gross = Number(s.subtotal || s.grandTotal || 0);
          const disc = Number(s.discountTotal || 0) + Number(s.loyaltyDiscount || 0);
          const net = roundMoney(Math.max(0, gross - disc));
          const grand = Number(s.grandTotal || 0);
          const cogs = Number(s.costOfGoodsSold || 0);
          const ch = normalizeStoredSaleChannel(s.saleChannel);
          return {
            id: s.id,
            invoiceNumber: s.invoiceNumber,
            date: s.date,
            locationId: s.locationId,
            customerName: perms.canViewCustomerPii ? s.customerName : 'Walk-in',
            saleChannel: ch,
            subtotal: gross,
            grandTotal: grand,
            netSales: net,
            discountTotal: disc,
            paymentStatus: s.paymentStatus,
            status: s.status || 'completed',
            cashierName: s.cashierName || '',
            ...(perms.canViewProfitAndCost
              ? {
                  costOfGoodsSold: cogs,
                  grossProfit: roundMoney(net - cogs),
                }
              : {}),
          };
        });
        return {
          type,
          rows: paged,
          total: filtered.length,
          limit,
          offset,
          hasMore: offset + limit < filtered.length,
          isComplete: !salesRes.truncated,
          ...maskedFlag,
          summary: {
            grossSales: sumGross,
            discounts: sumDiscounts,
            netSales: sumNet,
            ...(perms.canViewProfitAndCost
              ? {
                  cogs: sumCogs,
                  grossProfit: sumProfit,
                  marginPercent: sumNet > 0 ? Math.round(((sumProfit / sumNet) * 100) * 100) / 100 : 0,
                }
              : {}),
          },
        };
      }

      if (type === 'returns') {
        const [retRes, salesRes] = await Promise.all([
          conn
            ? queryAllMysqlRowsPaged(conn, 'returns', {
                whereSql: [
                  'LEFT(`date`, 10) >= ?',
                  'LEFT(`date`, 10) <= ?',
                  ...(effectiveBranch ? ['`locationId` = ?'] : []),
                ].join(' AND '),
                params: [fromDate, toDate, ...(effectiveBranch ? [effectiveBranch] : [])],
                orderBySql: '`date` DESC, `id` ASC',
              })
            : fsDb
            ? queryAllFirestoreDocsPaged(fsDb, 'returns', branchFilter)
            : Promise.resolve({ rows: [], truncated: false }),
          conn
            ? queryAllMysqlRowsPaged(conn, 'sales', {
                whereSql: effectiveBranch ? '`locationId` = ?' : undefined,
                params: effectiveBranch ? [effectiveBranch] : [],
                orderBySql: '`id` ASC',
              })
            : fsDb
            ? queryAllFirestoreDocsPaged(fsDb, 'sales', branchFilter)
            : Promise.resolve({ rows: [], truncated: false }),
        ]);
        const salesById = new Map<string, Record<string, any>>();
        const salesByInvoice = new Map<string, Record<string, any>>();
        for (const s of salesRes.rows) {
          if (s?.id) salesById.set(String(s.id), s);
          if (s?.invoiceNumber) salesByInvoice.set(String(s.invoiceNumber).trim().toUpperCase(), s);
        }
        const filtered = retRes.rows.filter((r) => {
          if (dummySession.isDummyAdmin && !isItemVisibleToDummyAdmin(r.returnNumber || r.originalInvoiceNumber || r.id, dummySession.percentage)) {
            return false;
          }
          if (effectiveBranch && String(r.locationId || '') !== effectiveBranch) return false;
          const dk = String(r.date || '').slice(0, 10);
          if (!dk || dk < fromDate || dk > toDate) return false;
          const ch = resolveReturnChannel(r, salesById, salesByInvoice);
          if (channel !== 'ALL' && ch !== channel) return false;
          return true;
        });
        const totalRefund = filtered.reduce((acc, r) => acc + Math.max(0, Number(r.totalRefundValue || 0)), 0);
        const totalRefundExTax = filtered.reduce(
          (acc, r) => acc + Math.max(0, Number(r.totalRefundValue || 0) - Math.max(0, Number(r.taxReversedTotal || 0))),
          0
        );
        const paged = filtered.slice(offset, offset + limit).map((r) => ({
          id: r.id,
          returnNumber: r.returnNumber,
          originalInvoiceNumber: r.originalInvoiceNumber,
          date: r.date,
          locationId: r.locationId,
          saleChannel: resolveReturnChannel(r, salesById, salesByInvoice),
          totalRefundValue: Number(r.totalRefundValue || 0),
          taxReversedTotal: Number(r.taxReversedTotal || 0),
          netRefundExTax: roundMoney(Math.max(0, Number(r.totalRefundValue || 0) - Math.max(0, Number(r.taxReversedTotal || 0)))),
          settlementMethod: r.settlementMethod,
          type: r.type,
        }));
        return {
          type,
          rows: paged,
          total: filtered.length,
          limit,
          offset,
          hasMore: offset + limit < filtered.length,
          isComplete: !retRes.truncated && !salesRes.truncated,
          ...maskedFlag,
          summary: {
            totalRefundValue: roundMoney(totalRefund),
            totalRefundExTax: roundMoney(totalRefundExTax),
          },
        };
      }

      if (type === 'suppliers') {
        const supRes = conn
          ? await queryAllMysqlRowsPaged(conn, 'suppliers', {
              whereSql: effectiveBranch
                ? "(`locationId` = ? OR `locationId` IS NULL OR `locationId` = '' OR `locationId` = 'all')"
                : undefined,
              params: effectiveBranch ? [effectiveBranch] : [],
              orderBySql: '`id` ASC',
            })
          : fsDb
          ? await queryAllFirestoreDocsPaged(fsDb, 'suppliers', branchFilter)
          : { rows: [], truncated: false };
        const totalPayable = supRes.rows.reduce((acc, s) => acc + Number(s.outstandingPayable || 0), 0);
        const paged = supRes.rows.slice(offset, offset + limit).map((s) => ({
          id: s.id,
          name: s.name,
          companyName: s.companyName,
          locationId: s.locationId,
          totalPurchases: Number(s.totalPurchases || 0),
          paidAmount: Number(s.paidAmount || 0),
          outstandingPayable: Number(s.outstandingPayable || 0),
        }));
        return {
          type,
          rows: paged,
          total: supRes.rows.length,
          limit,
          offset,
          hasMore: offset + limit < supRes.rows.length,
          isComplete: !supRes.truncated,
          summary: { totalOutstandingPayable: roundMoney(totalPayable) },
        };
      }

      if (type === 'journal') {
        if (dummySession.isDummyAdmin && dummySession.maskReportsRevenue !== false) {
          return {
            type,
            rows: [],
            total: 0,
            limit,
            offset,
            hasMore: false,
            isComplete: true,
            isDummyMasked: true,
            summary: { totalDebit: 0, totalCredit: 0 },
          };
        }
        const jeRes = conn
          ? await queryAllMysqlRowsPaged(conn, 'journal_entries', {
              whereSql: [
                'LEFT(`postingDate`, 10) >= ?',
                'LEFT(`postingDate`, 10) <= ?',
                ...(effectiveBranch ? ['`locationId` = ?'] : []),
              ].join(' AND '),
              params: [fromDate, toDate, ...(effectiveBranch ? [effectiveBranch] : [])],
              orderBySql: '`postingDate` DESC, `id` ASC',
            })
          : fsDb
          ? await queryAllFirestoreDocsPaged(fsDb, 'journalEntries', branchFilter)
          : { rows: [], truncated: false };
        const filtered = jeRes.rows.filter((je) => {
          const pd = String(je.postingDate || '').slice(0, 10);
          if (!pd || pd < fromDate || pd > toDate) return false;
          if (channel !== 'ALL' && normalizeStoredSaleChannel(je.saleChannel) !== channel) return false;
          return true;
        });
        const totalDebit = filtered.reduce((acc, je) => acc + Number(je.totalDebit || 0), 0);
        const totalCredit = filtered.reduce((acc, je) => acc + Number(je.totalCredit || 0), 0);
        const paged = filtered.slice(offset, offset + limit).map((je) => ({
          id: je.id,
          entryNumber: je.entryNumber,
          postingDate: je.postingDate,
          locationId: je.locationId,
          sourceModule: je.sourceModule,
          sourceReference: je.sourceReference,
          saleChannel: normalizeStoredSaleChannel(je.saleChannel),
          description: je.description,
          totalDebit: Number(je.totalDebit || 0),
          totalCredit: Number(je.totalCredit || 0),
          status: je.status,
        }));
        return {
          type,
          rows: paged,
          total: filtered.length,
          limit,
          offset,
          hasMore: offset + limit < filtered.length,
          isComplete: !jeRes.truncated,
          summary: {
            totalDebit: roundMoney(totalDebit),
            totalCredit: roundMoney(totalCredit),
          },
        };
      }

      if (type === 'inventory') {
        const fabRes = conn
          ? await queryAllMysqlRowsPaged(conn, 'fabrics', { orderBySql: '`id` ASC' })
          : fsDb
          ? await queryAllFirestoreDocsPaged(fsDb, 'fabrics', [])
          : { rows: [], truncated: false };
        const filtered = fabRes.rows.filter((f) => {
          if (productId && String(f.id) !== productId) return false;
          if (dummySession.isDummyAdmin && !isItemVisibleToDummyAdmin(f.code || f.id || f.barcode, dummySession.percentage)) {
            return false;
          }
          return true;
        });
        let totalQty = 0;
        let totalVal = 0;
        for (const f of filtered) {
          let stockObj: Record<string, any> = {};
          try {
            stockObj = typeof f.stockByLocation === 'string' ? JSON.parse(f.stockByLocation || '{}') : (f.stockByLocation || {});
          } catch {
            stockObj = {};
          }
          const qty = effectiveBranch
            ? Math.max(0, Number(stockObj[effectiveBranch] ?? 0))
            : Object.values(stockObj).reduce<number>((a, b) => a + Math.max(0, Number(b || 0)), 0);
          totalQty += qty;
          totalVal = roundMoney(totalVal + qty * Math.max(0, Number(f.costPrice || 0)));
        }
        const rows = filtered.slice(offset, offset + limit).map((f) => {
          let stockObj: Record<string, any> = {};
          let variants: any[] = [];
          try {
            stockObj = typeof f.stockByLocation === 'string' ? JSON.parse(f.stockByLocation || '{}') : (f.stockByLocation || {});
          } catch {
            stockObj = {};
          }
          try {
            variants = Array.isArray(f.variants) ? f.variants : typeof f.variants === 'string' ? JSON.parse(f.variants || '[]') : [];
          } catch {
            variants = [];
          }
          const qty = effectiveBranch
            ? Math.max(0, Number(stockObj[effectiveBranch] ?? 0))
            : Object.values(stockObj).reduce<number>((a, b) => a + Math.max(0, Number(b || 0)), 0);
          return {
            id: f.id,
            name: f.name,
            code: f.code,
            category: f.category,
            stockQty: qty,
            retailPrice: Number(f.retailPrice || 0),
            ...(perms.canViewInventoryValuation
              ? { costPrice: Number(f.costPrice || 0), stockValue: roundMoney(qty * Math.max(0, Number(f.costPrice || 0))) }
              : {}),
            variants: variants.filter(Boolean).map((v: any) => {
              let vs: Record<string, any> = {};
              try {
                vs = typeof v?.stockByLocation === 'string'
                  ? JSON.parse(v.stockByLocation || '{}')
                  : (v?.stockByLocation && typeof v.stockByLocation === 'object' ? v.stockByLocation : {});
              } catch {
                vs = {};
              }
              const vq = effectiveBranch
                ? Math.max(0, Number(vs[effectiveBranch] ?? 0))
                : Object.values(vs).reduce<number>((a, b) => a + Math.max(0, Number(b || 0)), 0);
              return { id: v.id, color: v.color, size: v.size, sku: v.sku, stockQty: vq };
            }),
          };
        });
        return {
          type,
          rows,
          total: filtered.length,
          limit,
          offset,
          hasMore: offset + limit < filtered.length,
          isComplete: !fabRes.truncated,
          ...maskedFlag,
          summary: {
            totalUnits: Math.round(totalQty * 10000) / 10000,
            ...(perms.canViewInventoryValuation ? { totalStockValue: totalVal } : {}),
          },
        };
      }

      if (type === 'cash') {
        const cashRes = conn
          ? await queryAllMysqlRowsPaged(conn, 'cash_transactions', {
              whereSql: [
                "LEFT(COALESCE(NULLIF(`date`, ''), `timestamp`), 10) >= ?",
                "LEFT(COALESCE(NULLIF(`date`, ''), `timestamp`), 10) <= ?",
                ...(effectiveBranch ? ['`locationId` = ?'] : []),
              ].join(' AND '),
              params: [fromDate, toDate, ...(effectiveBranch ? [effectiveBranch] : [])],
              orderBySql: '`date` DESC, `id` ASC',
            })
          : fsDb
          ? await queryAllFirestoreDocsPaged(fsDb, 'cashTransactions', branchFilter)
          : { rows: [], truncated: false };
        const filtered = cashRes.rows.filter((c) => {
          if (dummySession.isDummyAdmin && !isItemVisibleToDummyAdmin(c.id || c.description, dummySession.percentage)) {
            return false;
          }
          if (effectiveBranch && String(c.locationId || '') !== effectiveBranch) return false;
          const dk = String(c.date || c.timestamp || '').slice(0, 10);
          return Boolean(dk) && dk >= fromDate && dk <= toDate;
        });
        const totalIn = filtered
          .filter((c) => String(c.type || '').toLowerCase() === 'cash_in')
          .reduce((acc, c) => acc + Math.max(0, Number(c.amount || 0)), 0);
        const totalOut = filtered
          .filter((c) => String(c.type || '').toLowerCase() === 'cash_out')
          .reduce((acc, c) => acc + Math.max(0, Number(c.amount || 0)), 0);
        const paged = filtered.slice(offset, offset + limit).map((c) => ({
          id: c.id,
          date: c.date || c.timestamp,
          locationId: c.locationId,
          type: c.type,
          category: c.category,
          amount: Number(c.amount || 0),
          description: c.description,
          performedBy: c.performedBy || c.handledBy || '',
        }));
        return {
          type,
          rows: paged,
          total: filtered.length,
          limit,
          offset,
          hasMore: offset + limit < filtered.length,
          isComplete: !cashRes.truncated,
          ...maskedFlag,
          summary: {
            totalCashIn: roundMoney(totalIn),
            totalCashOut: roundMoney(totalOut),
            netCashFlow: roundMoney(totalIn - totalOut),
          },
        };
      }

      if (type === 'customers') {
        const [custRes, creditRes] = await Promise.all([
          conn
            ? queryAllMysqlRowsPaged(conn, 'customers', { orderBySql: '`id` ASC' })
            : fsDb
            ? queryAllFirestoreDocsPaged(fsDb, 'customers', [])
            : Promise.resolve({ rows: [], truncated: false }),
          perms.canViewWholesaleCredit
            ? conn
              ? queryAllMysqlRowsPaged(conn, 'customer_credit_accounts', { orderBySql: '`customerId` ASC' })
              : fsDb
              ? queryAllFirestoreDocsPaged(fsDb, 'customerCreditAccounts', [])
              : Promise.resolve({ rows: [], truncated: false })
            : Promise.resolve({ rows: [], truncated: false }),
        ]);
        const creditByCustomer = new Map<string, Record<string, any>>();
        for (const acc of creditRes.rows) {
          if (acc?.customerId) creditByCustomer.set(String(acc.customerId), acc);
        }
        const filtered = custRes.rows.filter((c) => {
          if (!effectiveBranch) return true;
          const loc = String(c.locationId || c.homeLocationId || '');
          return !loc || loc === effectiveBranch;
        });
        const totalOutstanding = perms.canViewWholesaleCredit
          ? filtered.reduce((acc, c) => {
              const cr = creditByCustomer.get(String(c.id));
              return acc + Math.max(0, Number(cr?.currentBalance ?? cr?.outstandingBalance ?? c.outstandingBalance ?? 0));
            }, 0)
          : 0;
        const paged = filtered.slice(offset, offset + limit).map((c) => {
          const credit = creditByCustomer.get(String(c.id));
          return {
            id: c.id,
            name: c.name,
            phone: perms.canViewCustomerPii ? c.phone || '' : '',
            type: c.type || c.customerType || 'RETAIL',
            totalSpent: Number(c.totalSpent || 0),
            visitCount: Number(c.visitCount || 0),
            ...(perms.canViewWholesaleCredit && credit
              ? {
                  creditLimit: Number(credit.creditLimit || 0),
                  outstandingBalance: Number(credit.currentBalance ?? credit.outstandingBalance ?? 0),
                  overdueBalance: Number(credit.overdueBalance || 0),
                }
              : {}),
          };
        });
        return {
          type,
          rows: paged,
          total: filtered.length,
          limit,
          offset,
          hasMore: offset + limit < filtered.length,
          isComplete: !custRes.truncated && !creditRes.truncated,
          summary: perms.canViewWholesaleCredit ? { totalOutstanding: roundMoney(totalOutstanding) } : {},
        };
      }

      return { type, rows: [], total: 0, limit, offset, hasMore: false, isComplete: true };
    });
  });

  // ---------------------------------------------------------------------------
  // System Data Backup, Export & Restore (Super Admin Only, MySQL)
  // ---------------------------------------------------------------------------
  app.post('/api/db/mysql/export-backup', apiRateLimiter, async (req, res) => {
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider !== 'mysql') {
      return res.status(409).json({
        success: false,
        code: 'AUTHORITATIVE_BACKEND_MISMATCH',
        error: 'MySQL backup export is blocked while another backend is active.',
      });
    }
    const authCtx = extractIdentityAndOverride(req, res);
    if (!authCtx) return;
    const { session: tokenSession } = authCtx;
    const cfg = resolveEffectiveMysqlConfig(req, res, tokenSession.role);
    if (!cfg) return;

    let conn: mysql.Connection | null = null;
    try {
      conn = await createConnection(cfg);
      const liveRes = await resolveMySqlLiveStaff(conn, tokenSession.staffId, tokenSession);
      if (!liveRes.ok || !liveRes.user) {
        return res.status(liveRes.statusCode || 403).json({
          success: false,
          code: liveRes.code || 'ACCOUNT_INVALID_OR_DEACTIVATED',
          error: liveRes.error || 'Staff account missing or deactivated.',
        });
      }
      const liveStaff = liveRes.user;
      if (liveStaff.role !== 'super_admin') {
        return res.status(403).json({ success: false, code: 'RBAC_FORBIDDEN', error: 'Only Super Admin can export a full MySQL system backup.' });
      }

      const snapshot: Record<string, any> = {
        version: '2.7',
        exportedAt: new Date().toISOString(),
        sourceBackend: 'mysql',
      };
      let totalRecords = 0;
      const errors: string[] = [];

      // Read store_settings safely (credentials redacted)
      try {
        const [settingsRows]: any = await conn.query('SELECT * FROM `store_settings` LIMIT 1');
        if (Array.isArray(settingsRows) && settingsRows[0]) {
          const unwrapped = unwrapMysqlStoreSettingsRow(settingsRows[0]);
          if (unwrapped) snapshot.storeSettings = unwrapped;
        }
      } catch (err: any) {
        if (err?.code !== 'ER_NO_SUCH_TABLE') errors.push(`store_settings: ${err?.message || 'read failed'}`);
      }

      for (const mapping of SYSTEM_BACKUP_MAPPINGS) {
        if (!ALLOWED_BACKUP_MYSQL_TABLES.has(mapping.mysqlTable)) continue;
        try {
          const [rawRows]: any = await conn.query(`SELECT * FROM \`${mapping.mysqlTable}\``);
          const list = Array.isArray(rawRows) ? rawRows : [];
          snapshot[mapping.jsonKey] = list.map((raw: any) => {
            const parsed = parseRowJsonFields(raw);
            return mapping.mysqlTable === 'staff_users' ? sanitizeStaffUserForBackup(parsed) : parsed;
          });
          totalRecords += snapshot[mapping.jsonKey].length;
        } catch (err: any) {
          snapshot[mapping.jsonKey] = [];
          if (err?.code !== 'ER_NO_SUCH_TABLE') {
            errors.push(`${mapping.mysqlTable}: ${err?.message || 'read failed'}`);
          }
        }
      }

      return res.json({ success: true, snapshot, totalRecords, errors });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: formatMySqlError(err, cfg) });
    } finally {
      if (conn) {
        try { await conn.end(); } catch {}
      }
    }
  });

  app.post('/api/db/mysql/restore-backup', apiRateLimiter, async (req, res) => {
    const provider = resolveAuthoritativeProvider(req, res);
    if (!provider) return;
    if (provider !== 'mysql') {
      return res.status(409).json({
        success: false,
        code: 'AUTHORITATIVE_BACKEND_MISMATCH',
        error: 'MySQL backup restore is blocked while another backend is active.',
      });
    }
    const authCtx = extractIdentityAndOverride(req, res);
    if (!authCtx) return;
    const { session: tokenSession } = authCtx;
    const cfg = resolveEffectiveMysqlConfig(req, res, tokenSession.role);
    if (!cfg) return;

    const rawSnapshot = req.body?.snapshot;
    const mode: 'merge' | 'replace' = req.body?.mode === 'replace' ? 'replace' : 'merge';
    if (!rawSnapshot || typeof rawSnapshot !== 'object' || Array.isArray(rawSnapshot)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', error: 'A valid backup snapshot object is required.' });
    }
    const snapshot = stripPrototypePollutionDeep(rawSnapshot) as Record<string, any>;

    let conn: mysql.Connection | null = null;
    try {
      conn = await createConnection(cfg);
      const liveRes = await resolveMySqlLiveStaff(conn, tokenSession.staffId, tokenSession);
      if (!liveRes.ok || !liveRes.user) {
        return res.status(liveRes.statusCode || 403).json({
          success: false,
          code: liveRes.code || 'ACCOUNT_INVALID_OR_DEACTIVATED',
          error: liveRes.error || 'Staff account missing or deactivated.',
        });
      }
      const liveStaff = liveRes.user;
      if (liveStaff.role !== 'super_admin') {
        return res.status(403).json({ success: false, code: 'RBAC_FORBIDDEN', error: 'Only Super Admin can restore a full MySQL system backup.' });
      }

      let restoredCount = 0;
      const tableCounts: Record<string, number> = {};
      const errors: string[] = [];
      let fkDisabled = false;

      await conn.beginTransaction();
      try {
        try {
          await conn.query('SET FOREIGN_KEY_CHECKS = 0');
          fkDisabled = true;
        } catch {}

        // 1. Restore store_settings while preserving live databaseConfig & dummy credentials
        if (snapshot.storeSettings && typeof snapshot.storeSettings === 'object' && !Array.isArray(snapshot.storeSettings)) {
          try {
            const cols = await getTableCols(conn, 'store_settings');
            const [existingRows]: any = await conn.query('SELECT * FROM `store_settings` WHERE `id` = ? LIMIT 1', ['global_config']);
            const existingRaw = Array.isArray(existingRows) && existingRows[0] ? existingRows[0] : null;
            let liveSettings: Record<string, any> | null = null;
            if (existingRaw) {
              const rawJson = existingRaw.settingsJson ?? existingRaw.settings_json;
              if (typeof rawJson === 'string' && rawJson.trim().startsWith('{')) {
                try { liveSettings = JSON.parse(rawJson); } catch { liveSettings = null; }
              } else if (rawJson && typeof rawJson === 'object') {
                liveSettings = { ...rawJson };
              }
            }
            const merged = mergePreservedStoreSettings(snapshot.storeSettings, liveSettings);
            await upsertMysqlFiltered(
              conn,
              'store_settings',
              cols,
              {
                id: 'global_config',
                featureModules: merged.featureModules ? JSON.stringify(merged.featureModules) : null,
                settingsJson: JSON.stringify(merged),
                updatedAt: new Date().toISOString(),
              },
              Boolean(existingRaw),
              'id'
            );
            tableCounts.store_settings = 1;
            restoredCount += 1;
          } catch (err: any) {
            if (err?.code !== 'ER_NO_SUCH_TABLE') errors.push(`store_settings: ${err?.message || 'restore failed'}`);
          }
        }

        // 2. Restore each allowed backup table
        for (const mapping of SYSTEM_BACKUP_MAPPINGS) {
          if (!ALLOWED_BACKUP_MYSQL_TABLES.has(mapping.mysqlTable)) continue;
          const rows = snapshot[mapping.jsonKey];
          if (!Array.isArray(rows)) continue;

          try {
            const cols = await getTableCols(conn, mapping.mysqlTable);
            if (cols.size === 0) continue;

            if (mode === 'replace' && !mapping.preserveOnReplace) {
              try {
                await conn.query(`DELETE FROM \`${mapping.mysqlTable}\``);
              } catch (delErr: any) {
                if (delErr?.code === 'ER_NO_SUCH_TABLE') continue;
                throw delErr;
              }
            } else if (mode === 'replace' && mapping.mysqlTable === 'staff_users') {
              // Never lock out the active Super Admin account during restore
              await conn.query('DELETE FROM `staff_users` WHERE `id` <> ? AND `id` <> ?', [liveStaff.id, 'usr_superadmin']);
            }

            let count = 0;
            for (const rawRow of rows) {
              if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) continue;
              const prepared = mapRecordForMysqlBackupRestore(mapping.mysqlTable, rawRow);
              const pkVal = prepared[mapping.idField] ?? prepared.id;
              if (!pkVal || !isSafeMasterDocId(String(pkVal))) continue;
              prepared[mapping.idField] = String(pkVal);

              // Preserve active Super Admin role & active flag so caller cannot accidentally lock themselves out
              if (mapping.mysqlTable === 'staff_users' && String(pkVal) === liveStaff.id) {
                prepared.role = 'super_admin';
                prepared.active = 1;
              }

              const [existing]: any = await conn.query(
                `SELECT \`${mapping.idField}\` FROM \`${mapping.mysqlTable}\` WHERE \`${mapping.idField}\` = ? LIMIT 1`,
                [prepared[mapping.idField]]
              );
              const isUpdate = Array.isArray(existing) && existing.length > 0;
              await upsertMysqlFiltered(conn, mapping.mysqlTable, cols, prepared, isUpdate, mapping.idField);
              count += 1;
            }
            tableCounts[mapping.mysqlTable] = count;
            restoredCount += count;
          } catch (err: any) {
            if (err?.code === 'ER_NO_SUCH_TABLE') continue;
            throw err;
          }
        }

        // 3. Record audit trail entry for the restore operation
        try {
          const auditCols = await getTableCols(conn, 'audit_events');
          if (auditCols.size > 0) {
            await upsertMysqlFiltered(
              conn,
              'audit_events',
              auditCols,
              {
                id: `aud_restore_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                eventType: 'SYSTEM_BACKUP_RESTORED',
                actorId: liveStaff.id,
                actorName: liveStaff.name || liveStaff.username,
                actorRole: liveStaff.role,
                targetEntity: 'system_backup',
                targetId: String(snapshot.version || 'v2'),
                summary: `System backup restored (${mode} mode, ${restoredCount} records across ${Object.keys(tableCounts).length} tables)`,
                createdAt: new Date().toISOString(),
              },
              false,
              'id'
            );
          }
        } catch {}

        await conn.commit();
      } catch (txErr) {
        try { await conn.rollback(); } catch {}
        throw txErr;
      } finally {
        if (fkDisabled) {
          try { await conn.query('SET FOREIGN_KEY_CHECKS = 1'); } catch {}
        }
      }

      return res.json({
        success: true,
        mode,
        restoredCount,
        tableCounts,
        errors,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: formatMySqlError(err, cfg) });
    } finally {
      if (conn) {
        try { await conn.end(); } catch {}
      }
    }
  });
}
