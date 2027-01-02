import {
  buildCashExpenseJournalInput,
  buildCustomerPaymentJournalInput,
  buildDefaultChartOfAccounts,
  buildPeriodClosingJournalInput,
  CreatePostedJournalInput,
  postBalancedJournalEntry,
} from '../erp/accountingEngine';
import { buildImmutableAuditEvent } from '../erp/auditEngine';
import {
  normalizeSaleLineItem,
  normalizeTailoringOrderConsumption,
  validateSalePayloadPreLedger,
} from '../erp/canonicalContracts';
import {
  ErpExecutionPolicy,
  ErpLedgerContextSnapshot,
  ErpMutationDelta,
  orchestrateCashExpenseErpEffects,
  orchestrateChequeStatusErpEffects,
  orchestrateCustomerPaymentErpEffects,
  orchestrateGrnErpEffects,
  orchestrateManualStockAdjustmentErpEffects,
  orchestrateReturnErpEffects,
  orchestrateSaleErpEffects,
  orchestrateSaleVoidErpEffects,
  orchestrateSupplierInvoiceErpEffects,
  orchestrateSupplierPaymentErpEffects,
  orchestrateTailoringConsumptionErpEffects,
  orchestrateTransferDispatchErpEffects,
  orchestrateTransferReceiptErpEffects,
  postGlBundleOrThrow,
} from '../erp/erpOrchestrator';
import { runErpIntegrityCheck } from '../erp/integrityChecker';
import { deriveLegacyStockByLocation, makeStockBalanceId } from '../erp/stockLedgerEngine';
import {
  buildServerSaleCashTx,
  buildServerSaleCreditTx,
  reconcileSaleAgainstServerAuthority,
} from './saleSecurityEngine';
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
import { getDefaultWarehouseId } from '../erp/warehouseEngine';
import {
  AuditEvent,
  BankAccount,
  CashTransaction,
  ChartOfAccount,
  ChequeRecord,
  Customer,
  CustomerCreditAccount,
  CustomerCreditTransaction,
  FabricItem,
  FiscalPeriod,
  GoodsReceivedNote,
  InterBranchSettlementEntry,
  InwardPurchaseOrder,
  JournalEntry,
  JournalLine,
  PaymentAllocation,
  PosShift,
  ReturnExchangeRecord,
  ReturnVoucher,
  SaleTransaction,
  StockBalance,
  StockMovementType,
  StockTransferNote,
  Supplier,
  SupplierInvoice,
  SupplierTransaction,
  SyncIdempotencyRecord,
  TailoringOrder,
} from '../types';
import {
  ErpOverrideClaims,
  ErpSessionUser,
  markOverrideConsumedInMemory,
  rolePermitsAction,
  SensitiveActionType,
  userHasBranchAccess,
  verifyOverrideTokenClaims,
} from './erpAuth';
import {
  FirestoreAdminLike,
  FirestoreDocRefLike,
  FirestoreTransactionLike,
  isValidFirestoreDocId,
  sanitizeFirestoreAdminData,
  upsertFirestoreStaffWithCredentials,
} from './firestoreAuth';

function roundMoney(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

function roundQty(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 10000) / 10000;
}

async function verifyWarehouseInAdminTx(
  db: FirestoreAdminLike,
  tx: FirestoreTransactionLike,
  warehouseId: string,
  expectedBranchId: string
): Promise<void> {
  const cleanWh = String(warehouseId || '').trim();
  if (!cleanWh) return;
  const whSnap = isValidFirestoreDocId(cleanWh)
    ? await tx.get(db.collection('warehouseLocations').doc(cleanWh))
    : null;
  assertWarehouseBelongsToBranch({
    warehouseLocationId: cleanWh,
    branchId: expectedBranchId,
    warehouseRow: whSnap?.exists ? (whSnap.data() as Record<string, any>) : null,
  });
}

function getPeriodId(dateIso?: string): string {
  return `fp_${(dateIso || new Date().toISOString()).slice(0, 7)}`;
}

function mergeLivePeriod(
  periods: FiscalPeriod[],
  periodSnapData?: FiscalPeriod | null
): FiscalPeriod[] {
  if (!periodSnapData) return periods;
  const idx = periods.findIndex((p) => p.id === periodSnapData.id);
  if (idx >= 0) {
    const next = [...periods];
    next[idx] = periodSnapData;
    return next;
  }
  return [...periods, periodSnapData];
}

function mergeLiveBalances(
  existing: StockBalance[],
  liveDocs: Array<StockBalance | null>
): StockBalance[] {
  const byId = new Map<string, StockBalance>(existing.map((b) => [b.id, b]));
  for (const b of liveDocs) {
    if (b) byId.set(b.id, b);
  }
  return Array.from(byId.values());
}

function mergeLiveFabrics(
  existing: FabricItem[],
  liveDocs: Array<FabricItem | null>
): FabricItem[] {
  const byId = new Map<string, FabricItem>(existing.map((f) => [f.id, f]));
  for (const f of liveDocs) {
    if (f) byId.set(f.id, f);
  }
  return Array.from(byId.values());
}

function applyDeltaToFabricDoc(
  fab: FabricItem,
  allNewBalances: StockBalance[]
): FabricItem {
  const fabBalances = allNewBalances.filter((b) => b.fabricId === fab.id);
  if (fabBalances.length === 0) return fab;
  const nextStockByLoc = deriveLegacyStockByLocation(
    fab.id,
    fabBalances,
    fab.stockByLocation || {}
  );
  let nextVariants = fab.variants;
  if (fab.variants && fab.variants.length > 0) {
    nextVariants = fab.variants.map((v) => {
      const vBals = fabBalances.filter((b) => b.variantId === v.id);
      if (vBals.length === 0) return v;
      const vLocs = { ...(v.stockByLocation || {}) };
      for (const b of vBals) {
        vLocs[b.branchId] = roundQty(b.onHandQty);
      }
      return { ...v, stockByLocation: vLocs };
    });
  }
  return {
    ...fab,
    stockByLocation: nextStockByLoc,
    ...(nextVariants ? { variants: nextVariants } : {}),
  };
}

function writeErpDeltaToAdminTx(
  db: FirestoreAdminLike,
  tx: FirestoreTransactionLike,
  delta: ErpMutationDelta,
  idempotencyKey?: string,
  overrideClaims?: ErpOverrideClaims,
  overrideReason?: string
): void {
  for (const sb of delta.newBalances) {
    tx.set(
      db.collection('stockBalances').doc(sb.id),
      sanitizeFirestoreAdminData(idempotencyKey ? { ...sb, lastIdempotencyKey: idempotencyKey } : sb),
      { merge: true }
    );
  }
  for (const sm of delta.newMovements) {
    tx.set(
      db.collection('stockMovements').doc(sm.id),
      sanitizeFirestoreAdminData(idempotencyKey ? { ...sm, idempotencyKey } : sm)
    );
  }
  for (const cs of delta.newCostSnapshots) {
    tx.set(
      db.collection('inventoryCostSnapshots').doc(cs.id),
      sanitizeFirestoreAdminData(idempotencyKey ? { ...cs, idempotencyKey } : cs)
    );
  }
  for (const je of delta.newJournalEntries) {
    tx.set(
      db.collection('journalEntries').doc(je.id),
      sanitizeFirestoreAdminData(idempotencyKey ? { ...je, idempotencyKey } : je)
    );
  }
  for (const jl of delta.newJournalLines) {
    tx.set(
      db.collection('journalLines').doc(jl.id),
      sanitizeFirestoreAdminData(idempotencyKey ? { ...jl, idempotencyKey } : jl)
    );
  }
  for (const ae of delta.newAuditEvents) {
    const stampedAudit: AuditEvent = {
      ...ae,
      ...(overrideClaims
        ? {
            approvedById: ae.approvedById || overrideClaims.approverId,
            approvedByName: ae.approvedByName || overrideClaims.approverName,
            ...(overrideReason && !ae.reason ? { reason: overrideReason } : {}),
          }
        : {}),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    };
    tx.set(db.collection('auditEvents').doc(ae.id), sanitizeFirestoreAdminData(stampedAudit));
  }
}

function writeIdempotencyAppliedAdminTx(
  db: FirestoreAdminLike,
  tx: FirestoreTransactionLike,
  idempotencyKey: string,
  operationType: string,
  resultDocId: string,
  resultPayload?: Record<string, any>
): void {
  const rec: SyncIdempotencyRecord & { resultPayload?: Record<string, any> } = {
    idempotencyKey,
    operationType,
    status: 'applied',
    resultDocId,
    processedAt: new Date().toISOString(),
  };
  if (resultPayload) {
    const serializedLen = JSON.stringify(resultPayload).length;
    if (serializedLen < 450_000) {
      rec.resultPayload = sanitizeFirestoreAdminData(resultPayload);
    }
  }
  tx.set(db.collection('syncIdempotencyKeys').doc(idempotencyKey), sanitizeFirestoreAdminData(rec));
}

async function resolveCoaForServerTx(
  db: FirestoreAdminLike,
  snapshotCoa?: ChartOfAccount[]
): Promise<ChartOfAccount[]> {
  if (Array.isArray(snapshotCoa) && snapshotCoa.length > 0) {
    return snapshotCoa;
  }
  const snap = await db.collection('chartOfAccounts').get();
  if (!snap.empty) {
    return snap.docs.map((d) => d.data() as ChartOfAccount);
  }
  return buildDefaultChartOfAccounts();
}

function buildServerSnapshot(
  session: ErpSessionUser,
  coa: ChartOfAccount[],
  base?: Partial<ErpLedgerContextSnapshot>
): ErpLedgerContextSnapshot {
  return {
    coa,
    fiscalPeriods: Array.isArray(base?.fiscalPeriods) ? base!.fiscalPeriods! : [],
    journalEntries: Array.isArray(base?.journalEntries) ? base!.journalEntries! : [],
    stockBalances: Array.isArray(base?.stockBalances) ? base!.stockBalances! : [],
    stockMovements: Array.isArray(base?.stockMovements) ? base!.stockMovements! : [],
    fabrics: Array.isArray(base?.fabrics) ? base!.fabrics! : [],
    actorId: session.staffId,
    actorName: session.name || session.username,
    actorRole: session.role,
  };
}

export interface OverrideTxContext {
  overrideToken?: string;
  expectedAction?: SensitiveActionType;
  branchId: string;
  signingSecret: string;
  targetId?: string;
  amount?: number;
}

/**
 * Verifies & consumes a single-use override token atomically inside Firestore `runTransaction`.
 * Fails CLOSED: if `syncIdempotencyKeys/ovr_<id>` already exists or any verification fails, rejects.
 */
async function verifyAndConsumeOverrideAdminTx(
  db: FirestoreAdminLike,
  tx: FirestoreTransactionLike,
  session: ErpSessionUser,
  ctx: OverrideTxContext
): Promise<{
  required: boolean;
  claims?: ErpOverrideClaims;
  precheckedRef?: FirestoreDocRefLike;
  ovrKey?: string;
}> {
  const rawToken = String(ctx.overrideToken || '').trim();
  const action = ctx.expectedAction;
  if (!action) {
    return { required: false };
  }

  const callerPermitted = rolePermitsAction(session.role, action);
  if (!rawToken) {
    if (!callerPermitted) {
      throw new Error(
        `OVERRIDE_REQUIRED: Role "${session.role}" requires Manager/Admin override authorization for "${action}".`
      );
    }
    return { required: false };
  }

  const check = verifyOverrideTokenClaims(
    rawToken,
    action,
    ctx.branchId || session.assignedLocationId || (session.role === 'super_admin' ? 'all' : ''),
    ctx.signingSecret,
    {
      requestingStaffId: session.staffId,
      targetId: ctx.targetId,
      amount: ctx.amount,
    }
  );
  if (!check.valid || !check.claims) {
    throw new Error(`INVALID_OVERRIDE: ${check.reason || 'Invalid or expired manager override token.'}`);
  }

  const ovrKey = `ovr_${check.claims.overrideId}`;
  const ovrRef = db.collection('syncIdempotencyKeys').doc(ovrKey);
  const ovrSnap = await tx.get(ovrRef);
  if (ovrSnap.exists) {
    throw new Error('INVALID_OVERRIDE: Override token was already used.');
  }

  return { required: true, claims: check.claims, precheckedRef: ovrRef, ovrKey };
}

function commitConsumedOverrideInTx(
  tx: FirestoreTransactionLike,
  info: {
    claims?: ErpOverrideClaims;
    precheckedRef?: FirestoreDocRefLike;
    ovrKey?: string;
  },
  action: string
): void {
  if (!info.claims || !info.precheckedRef || !info.ovrKey) return;
  tx.set(info.precheckedRef, {
    idempotencyKey: info.ovrKey,
    operationType: `override_${action}`,
    status: 'consumed',
    resultDocId: info.claims.approverId,
    processedAt: new Date().toISOString(),
  });
}

function parseStoreAllowsNegativeStock(settingsData: Record<string, any> | undefined): boolean {
  if (!settingsData) return false;
  return Boolean(settingsData?.featureModules?.negativeStockAllowed);
}

export interface AdminErpTxResult {
  status: 'applied' | 'duplicate_ignored';
  resultDocId: string;
  extra: Record<string, any>;
}

// ============================================================================
// 1. Authoritative POS Sale Transaction
// ============================================================================
export async function executeAdminFirestoreSale(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const {
    sale,
    idempotencyKey,
    allowNegativeOverride,
    overrideReason,
    activeShift,
    chequeRecord,
    updatedOrigSales,
    snapshot,
  } = body;

  const validatedSale = validateSalePayloadPreLedger(sale);
  if (!userHasBranchAccess(session, validatedSale.locationId)) {
    throw new Error(
      `BRANCH_SCOPE_DENIED: User is assigned to branch "${session.assignedLocationId}" and cannot post sales for "${validatedSale.locationId}".`
    );
  }

  const idemKey = String(idempotencyKey || sale.idempotencyKey || `sale_${validatedSale.saleId}`);
  if (!isValidFirestoreDocId(idemKey) || !isValidFirestoreDocId(validatedSale.saleId)) {
    throw new Error('Invalid saleId or idempotencyKey format.');
  }

  const lineRequestsDiscount = validatedSale.lines.some((l) => Number(l.discountPercent || 0) > 0);
  const requiresDiscountOverride =
    Number(sale.discountTotal || sale.discountAmount || 0) > 0 || lineRequestsDiscount;
  const expectedOverrideAction: SensitiveActionType | undefined = allowNegativeOverride
    ? 'stock_adjustment'
    : requiresDiscountOverride
    ? 'discount_override'
    : undefined;

  const coa = await resolveCoaForServerTx(db, snapshot?.coa);
  const baseSnapshot = buildServerSnapshot(session, coa, snapshot);
  const periodId = getPeriodId(sale.date);

  let consumedOverrideId: string | undefined;

  const txRes = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const settingsRef = db.collection('storeSettings').doc('global_config');
    const periodRef = db.collection('fiscalPeriods').doc(periodId);

    const uniqueFabIds = Array.from(
      new Set(validatedSale.lines.map((l) => l.fabricId).filter(Boolean))
    );
    const balanceKeys = Array.from(
      new Set(
        validatedSale.lines.map((l) =>
          makeStockBalanceId(
            l.fabricId,
            l.variantId || 'base',
            l.raw?.warehouseLocationId ||
              getDefaultWarehouseId(validatedSale.locationId, l.isReturn ? 'returns' : 'showroom')
          )
        )
      )
    );

    const fabRefs = uniqueFabIds.map((id) => db.collection('fabrics').doc(id));
    const balRefs = balanceKeys.map((id) => db.collection('stockBalances').doc(id));
    const custRef = sale.customerId ? db.collection('customers').doc(String(sale.customerId)) : null;
    const creditAccRef = sale.customerId
      ? db.collection('customerCreditAccounts').doc(String(sale.customerId))
      : null;
    const shiftRef = activeShift?.id ? db.collection('posShifts').doc(String(activeShift.id)) : null;
    const rawAppliedVouchers = Array.isArray(sale.appliedReturnVouchers)
      ? sale.appliedReturnVouchers
      : [];
    const voucherRefs = rawAppliedVouchers
      .map((v: any) => String(v?.voucherId || v?.id || '').trim())
      .filter((id: string) => id && isValidFirestoreDocId(id))
      .map((id: string) => db.collection('returnVouchers').doc(id));
    const chqGuardRef = chequeRecord?.chequeNumber
      ? db.collection('syncIdempotencyKeys').doc(`chq_num_${chequeRecord.chequeNumber}`)
      : null;

    // Read idempotency, override, authoritative catalog, vouchers, and pricing rules inside tx
    const [
      idemSnap,
      settingsSnap,
      periodSnap,
      fabSnaps,
      balSnaps,
      custSnap,
      creditAccSnap,
      shiftSnap,
      voucherSnaps,
      pricingRulesSnap,
      chqGuardSnap,
      ovrInfo,
    ] = await Promise.all([
      tx.get(idemRef),
      tx.get(settingsRef),
      tx.get(periodRef),
      Promise.all(fabRefs.map((r) => tx.get(r))),
      Promise.all(balRefs.map((r) => tx.get(r))),
      custRef ? tx.get(custRef) : Promise.resolve(null),
      creditAccRef ? tx.get(creditAccRef) : Promise.resolve(null),
      shiftRef ? tx.get(shiftRef) : Promise.resolve(null),
      Promise.all(voucherRefs.map((r) => tx.get(r))),
      db.collection('pricingRules').get(),
      chqGuardRef ? tx.get(chqGuardRef) : Promise.resolve(null),
      verifyAndConsumeOverrideAdminTx(db, tx, session, {
        overrideToken,
        expectedAction: expectedOverrideAction,
        branchId: validatedSale.locationId,
        signingSecret,
      }),
    ]);

    if (idemSnap.exists) {
      const existingData = idemSnap.data() || {};
      if (existingData.status === 'applied' || existingData.status === 'duplicate_ignored') {
        const cachedPayload = existingData.resultPayload || {};
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existingData.resultDocId || validatedSale.saleId),
          extra: {
            ...cachedPayload,
            sale: cachedPayload.sale || sale,
          },
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate request in progress.');
    }

    if (chqGuardSnap?.exists && chqGuardSnap.data()?.resultDocId !== chequeRecord?.id) {
      throw new Error(
        `DUPLICATE_CHEQUE: Cheque #${chequeRecord?.chequeNumber} is already recorded.`
      );
    }

    // Round 4 P0: Enforce warehouseLocationId -> branchId ownership on every sale line
    const lineWarehouseIds = Array.from(
      new Set(
        validatedSale.lines
          .map((l) => String(l.raw?.warehouseLocationId || '').trim())
          .filter(Boolean)
      )
    );
    for (const whId of lineWarehouseIds) {
      await verifyWarehouseInAdminTx(db, tx, whId, validatedSale.locationId);
    }

    const storeAllowsNegative = parseStoreAllowsNegativeStock(
      settingsSnap.exists ? settingsSnap.data() : undefined
    );
    const canOverrideNegative = Boolean(
      allowNegativeOverride &&
        (rolePermitsAction(session.role, 'stock_adjustment') ||
          (ovrInfo.claims && ovrInfo.claims.action === 'stock_adjustment'))
    );
    const allowNegative = storeAllowsNegative || canOverrideNegative;

    // Build authoritative catalog & voucher maps strictly from live Firestore reads (never client snapshot!)
    const fabricsById = new Map<string, Record<string, any>>();
    for (const snap of fabSnaps) {
      if (snap.exists) {
        const data = snap.data() || {};
        const fabId = String(data.id || '');
        if (fabId) fabricsById.set(fabId, data);
      }
    }
    const vouchersById = new Map<string, Record<string, any>>();
    for (const vs of voucherSnaps) {
      if (vs.exists) {
        const vData = vs.data() || {};
        const vid = String(vData.id || '');
        if (vid) vouchersById.set(vid, vData);
      }
    }
    const pricingRulesList = pricingRulesSnap?.docs
      ? pricingRulesSnap.docs.map((d) => d.data() || {})
      : [];
    const hasDiscountOverride = Boolean(
      rolePermitsAction(session.role, 'discount_override') ||
        (ovrInfo.claims && ovrInfo.claims.action === 'discount_override')
    );

    const reconciled = reconcileSaleAgainstServerAuthority(sale, {
      fabricsById,
      pricingRules: pricingRulesList,
      storeSettings: settingsSnap.exists ? settingsSnap.data() : null,
      vouchersById,
      hasDiscountOverride,
      actorId: session.staffId,
      actorName: session.name || session.username,
      branchId: validatedSale.locationId,
    });

    const liveSnapshot: ErpLedgerContextSnapshot = {
      ...baseSnapshot,
      fiscalPeriods: mergeLivePeriod(
        baseSnapshot.fiscalPeriods,
        periodSnap.exists ? (periodSnap.data() as FiscalPeriod) : null
      ),
      fabrics: Array.from(fabricsById.values()) as FabricItem[],
      stockBalances: mergeLiveBalances(
        baseSnapshot.stockBalances,
        balSnaps.map((s) => (s.exists ? (s.data() as StockBalance) : null))
      ),
    };

    const stampedInputSale: SaleTransaction = {
      ...reconciled.sale,
      id: validatedSale.saleId,
      invoiceNumber: validatedSale.invoiceNumber,
      locationId: validatedSale.locationId,
      cashierName: session.name || session.username,
      idempotencyKey: idemKey,
    };

    const policy: ErpExecutionPolicy = {
      allowNegativeStock: allowNegative,
      strictMissingBalance: true,
      allowMigrationSeed: false,
      ...(ovrInfo.claims
        ? {
            overrideMetadata: {
              approvedById: ovrInfo.claims.approverId,
              approvedByName: ovrInfo.claims.approverName,
              approvedByRole: ovrInfo.claims.approverRole,
              reason: overrideReason || 'Manager override',
              overrideTokenId: ovrInfo.claims.overrideId,
            },
          }
        : {}),
    };

    const delta = orchestrateSaleErpEffects(liveSnapshot, stampedInputSale, policy);

    const creditAdd = reconciled.serverCreditTotal;
    const liveCust = custSnap?.exists ? (custSnap.data() as Customer) : null;
    const liveAcc = creditAccSnap?.exists
      ? (creditAccSnap.data() as CustomerCreditAccount)
      : null;
    const prevCreditBal = roundMoney(
      Number(liveAcc?.outstandingBalance ?? liveCust?.outstandingBalance ?? 0)
    );
    const nextCreditBal = roundMoney(prevCreditBal + creditAdd);

    if (creditAdd > 0 && liveAcc) {
      if (liveAcc.isBlocked) {
        throw new Error(
          `CREDIT_LIMIT_BLOCKED: Customer credit account for "${stampedInputSale.customerId}" is blocked.`
        );
      }
      const limit = Number(liveAcc.creditLimit ?? liveCust?.creditLimit ?? 0);
      if (
        limit > 0 &&
        nextCreditBal > limit + 0.01 &&
        !ovrInfo.claims &&
        !rolePermitsAction(session.role, 'credit_limit_change')
      ) {
        throw new Error(
          `CREDIT_LIMIT_EXCEEDED: Credit total ${nextCreditBal.toFixed(2)} exceeds limit ${limit.toFixed(2)}.`
        );
      }
    }

    // Consume override atomically inside Firestore Tx
    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, expectedOverrideAction || 'sale');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    // Atomic Writes
    tx.set(
      db.collection('sales').doc(delta.updatedSale.id),
      sanitizeFirestoreAdminData(delta.updatedSale)
    );

    for (const fabId of uniqueFabIds) {
      const baseFab = liveSnapshot.fabrics.find((f) => f.id === fabId);
      if (baseFab) {
        tx.set(
          db.collection('fabrics').doc(fabId),
          sanitizeFirestoreAdminData(applyDeltaToFabricDoc(baseFab, delta.newBalances)),
          { merge: true }
        );
      }
    }

    if (custRef && liveCust) {
      const ptsDelta =
        Math.max(0, Number(stampedInputSale.loyaltyPointsEarned || 0)) -
        Math.max(0, Number(stampedInputSale.loyaltyPointsUsed || 0));
      tx.set(
        custRef,
        sanitizeFirestoreAdminData({
          ...liveCust,
          outstandingBalance: roundMoney(Number(liveCust.outstandingBalance || 0) + creditAdd),
          totalPurchases: roundMoney(
            Number(liveCust.totalPurchases || 0) + reconciled.serverGrandTotal
          ),
          loyaltyPoints: Math.max(0, Number(liveCust.loyaltyPoints || 0) + ptsDelta),
        }),
        { merge: true }
      );
    }

    if (creditAccRef && liveAcc && creditAdd > 0) {
      tx.set(
        creditAccRef,
        sanitizeFirestoreAdminData({
          ...liveAcc,
          totalCreditSales: roundMoney(Number(liveAcc.totalCreditSales || 0) + creditAdd),
          outstandingBalance: nextCreditBal,
        }),
        { merge: true }
      );
    }

    // Server-derived customer credit tx (never accepts client customerCreditTx!)
    const derivedCreditTx = buildServerSaleCreditTx({
      sale: delta.updatedSale,
      creditAmount: creditAdd,
      balanceAfter: nextCreditBal,
      actorName: session.name || session.username,
    });
    if (derivedCreditTx) {
      tx.set(
        db.collection('customerCreditTxs').doc(derivedCreditTx.id),
        sanitizeFirestoreAdminData(derivedCreditTx)
      );
    }

    // Server-derived atomic shift delta update (never overwrites with client activeShift totals!)
    const shiftId = shiftSnap?.exists ? String(activeShift?.id || '') : undefined;
    if (shiftRef && shiftSnap?.exists) {
      const liveShift = shiftSnap.data() as PosShift;
      if (liveShift.locationId && liveShift.locationId !== validatedSale.locationId) {
        throw new Error(
          `BRANCH_SCOPE_DENIED: Shift "${shiftId}" belongs to branch "${liveShift.locationId}".`
        );
      }
      if (liveShift.status === 'closed') {
        throw new Error(`SHIFT_CLOSED: Cannot post sale to closed shift "${shiftId}".`);
      }
      const cashNet = reconciled.serverNetCashReceived;
      const cardNet = roundMoney(reconciled.serverCardTotal + reconciled.serverUpiTotal);
      const chequeNet = reconciled.serverChequeTotal;
      const creditNet = reconciled.serverCreditTotal;
      tx.set(
        shiftRef,
        sanitizeFirestoreAdminData({
          ...liveShift,
          cashSales: roundMoney(Number(liveShift.cashSales || 0) + cashNet),
          cardSales: roundMoney(Number(liveShift.cardSales || 0) + cardNet),
          creditSales: roundMoney(Number(liveShift.creditSales || 0) + creditNet),
          chequeSales: roundMoney(Number(liveShift.chequeSales || 0) + chequeNet),
          totalSalesAmount: roundMoney(
            Number(liveShift.totalSalesAmount || 0) + reconciled.serverGrandTotal
          ),
          expectedCashAtClose: roundMoney(Number(liveShift.expectedCashAtClose || 0) + cashNet),
          totalBillsProcessed: Number(liveShift.totalBillsProcessed || 0) + 1,
        }),
        { merge: true }
      );
    }

    // Server-derived cash transaction (never accepts client cashTx!)
    const derivedCashTx = buildServerSaleCashTx({
      sale: delta.updatedSale,
      netCashAmount: reconciled.serverNetCashReceived,
      shiftId,
      actorId: session.staffId,
      actorName: session.name || session.username,
    });
    if (derivedCashTx) {
      tx.set(
        db.collection('cashTransactions').doc(derivedCashTx.id),
        sanitizeFirestoreAdminData(derivedCashTx)
      );
    }

    // Server-validated cheque record locked to reconciled cheque tender amount
    if (
      reconciled.serverChequeTotal > 0 &&
      chequeRecord?.id &&
      isValidFirestoreDocId(chequeRecord.id) &&
      chequeRecord?.chequeNumber
    ) {
      tx.set(
        db.collection('cheques').doc(chequeRecord.id),
        sanitizeFirestoreAdminData({
          id: String(chequeRecord.id),
          chequeNumber: String(chequeRecord.chequeNumber).trim(),
          bankName: String(chequeRecord.bankName || '').slice(0, 120),
          amount: reconciled.serverChequeTotal,
          dueDate: chequeRecord.dueDate || delta.updatedSale.date,
          status: 'pending',
          type: 'received',
          partyName: delta.updatedSale.customerName || 'Walk-in',
          customerId: delta.updatedSale.customerId || null,
          referenceId: delta.updatedSale.id,
          locationId: delta.updatedSale.locationId,
          createdAt: new Date().toISOString(),
        })
      );
      if (chqGuardRef) {
        writeIdempotencyAppliedAdminTx(
          db,
          tx,
          `chq_num_${chequeRecord.chequeNumber}`,
          'cheque_unique',
          chequeRecord.id
        );
      }
    }

    // Server-verified return voucher redemptions ONLY (never mints new vouchers from client payload!)
    for (const vr of reconciled.verifiedVoucherRedemptions) {
      const vRef = db.collection('returnVouchers').doc(vr.voucherId);
      const liveV = vouchersById.get(vr.voucherId) as ReturnVoucher | undefined;
      if (!liveV) continue;
      const existingRedemptions = Array.isArray(liveV.redemptions) ? liveV.redemptions : [];
      tx.set(
        vRef,
        sanitizeFirestoreAdminData({
          ...liveV,
          remainingBalance: vr.remainingAfter,
          status: vr.nextStatus,
          redemptions: [
            ...existingRedemptions,
            {
              saleId: delta.updatedSale.id,
              invoiceNumber: delta.updatedSale.invoiceNumber,
              amount: vr.redeemedAmount,
              redeemedBy: session.name || session.username,
              redeemedAt: new Date().toISOString(),
            },
          ],
        }),
        { merge: true }
      );
    }

    // Allow updating original sale returnStatus strictly within allowlisted enum
    const ALLOWED_RET_STATUS = new Set(['none', 'partial_return', 'full_return', 'exchanged', 'voided']);
    if (Array.isArray(updatedOrigSales)) {
      for (const origUpd of updatedOrigSales) {
        if (
          origUpd?.id &&
          isValidFirestoreDocId(origUpd.id) &&
          ALLOWED_RET_STATUS.has(String(origUpd.returnStatus || ''))
        ) {
          tx.set(
            db.collection('sales').doc(origUpd.id),
            sanitizeFirestoreAdminData({ returnStatus: origUpd.returnStatus }),
            { merge: true }
          );
        }
      }
    }

    writeErpDeltaToAdminTx(
      db,
      tx,
      delta,
      idemKey,
      ovrInfo.claims,
      overrideReason || (canOverrideNegative ? 'Manager negative stock override' : undefined)
    );

    const extra = {
      sale: delta.updatedSale,
      costOfGoodsSold: delta.updatedSale.costOfGoodsSold,
      journalEntryId: delta.updatedSale.journalEntryId,
      delta,
    };
    writeIdempotencyAppliedAdminTx(db, tx, idemKey, 'sale', delta.updatedSale.id, extra);

    return {
      status: 'applied' as const,
      resultDocId: delta.updatedSale.id,
      extra,
    };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return txRes;
}

// ============================================================================
// 2. Authoritative Sale Void Transaction
// ============================================================================
export async function executeAdminFirestoreSaleVoid(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const { saleId, reason, idempotencyKey, snapshot } = body;
  const cleanReason = String(reason || '').trim();
  if (!isValidFirestoreDocId(saleId) || cleanReason.length < 3) {
    throw new Error('saleId and a void reason (minimum 3 characters) are required.');
  }

  const idemKey = String(idempotencyKey || `void_sale_${saleId}`);
  const coa = await resolveCoaForServerTx(db, snapshot?.coa);
  const baseSnapshot = buildServerSnapshot(session, coa, snapshot);
  const periodId = getPeriodId();
  let consumedOverrideId: string | undefined;

  const res = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const periodRef = db.collection('fiscalPeriods').doc(periodId);
    const saleRef = db.collection('sales').doc(saleId);

    // Pre-read sale + idempotency + period
    const [idemSnap, periodSnap, saleSnap] = await Promise.all([
      tx.get(idemRef),
      tx.get(periodRef),
      tx.get(saleRef),
    ]);

    if (idemSnap.exists) {
      const existingData = idemSnap.data() || {};
      if (existingData.status === 'applied' || existingData.status === 'duplicate_ignored') {
        const cachedPayload = existingData.resultPayload || {};
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existingData.resultDocId || saleId),
          extra: {
            ...cachedPayload,
            voidedSale: cachedPayload.voidedSale || (saleSnap.exists ? saleSnap.data() : undefined),
          },
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate request in progress.');
    }

    if (!saleSnap.exists) {
      throw new Error(`Sale "${saleId}" not found.`);
    }
    const liveSale = saleSnap.data() as SaleTransaction;
    if (liveSale.status === 'VOIDED' || liveSale.paymentStatus === 'VOIDED') {
      throw new Error(`ALREADY_VOIDED: Sale ${liveSale.invoiceNumber || saleId} is already voided.`);
    }
    if (!userHasBranchAccess(session, liveSale.locationId)) {
      throw new Error(
        `BRANCH_SCOPE_DENIED: Operator lacks permission to void sales in branch ${liveSale.locationId}.`
      );
    }
    // Round 4 P0: Prevent voiding a sale that has any partial/full return or exchange
    const retStatus = String(liveSale.returnStatus || '').toLowerCase();
    if (
      retStatus === 'partial_return' ||
      retStatus === 'full_return' ||
      retStatus === 'fully_returned' ||
      retStatus === 'exchanged'
    ) {
      throw new RedTeamSecurityError(
        'SALE_HAS_RETURNS',
        `Cannot void sale ${liveSale.invoiceNumber || saleId} because it has status "${retStatus}".`,
        409
      );
    }
    const existingReturnsSnap = await db
      .collection('returns')
      .where('originalSaleId', '==', String(saleId))
      .get();
    if (existingReturnsSnap.docs.length > 0) {
      throw new RedTeamSecurityError(
        'SALE_HAS_RETURNS',
        `Cannot void sale ${liveSale.invoiceNumber || saleId} because return record(s) already reference it.`,
        409
      );
    }

    const ovrInfo = await verifyAndConsumeOverrideAdminTx(db, tx, session, {
      overrideToken,
      expectedAction: 'sale_void',
      branchId: liveSale.locationId,
      signingSecret,
    });

    const normLines = (liveSale.items || []).map(normalizeSaleLineItem);
    const uniqueFabIds = Array.from(new Set(normLines.map((l) => l.fabricId).filter(Boolean)));
    const balIds = Array.from(
      new Set(
        normLines
          .filter((l) => l.fabricId)
          .map((l) =>
            makeStockBalanceId(
              l.fabricId,
              l.variantId || 'base',
              getDefaultWarehouseId(liveSale.locationId, l.isReturn ? 'returns' : 'showroom')
            )
          )
      )
    );
    const custRef = liveSale.customerId
      ? db.collection('customers').doc(String(liveSale.customerId))
      : null;
    const creditAccRef = liveSale.customerId
      ? db.collection('customerCreditAccounts').doc(String(liveSale.customerId))
      : null;
    const shiftRef = liveSale.shiftId ? db.collection('posShifts').doc(String(liveSale.shiftId)) : null;

    const [fabSnaps, balSnaps, custSnap, accSnap, shiftSnap] = await Promise.all([
      Promise.all(uniqueFabIds.map((id) => tx.get(db.collection('fabrics').doc(id)))),
      Promise.all(balIds.map((id) => tx.get(db.collection('stockBalances').doc(id)))),
      custRef ? tx.get(custRef) : Promise.resolve(null),
      creditAccRef ? tx.get(creditAccRef) : Promise.resolve(null),
      shiftRef ? tx.get(shiftRef) : Promise.resolve(null),
    ]);

    const liveSnapshot: ErpLedgerContextSnapshot = {
      ...baseSnapshot,
      fiscalPeriods: mergeLivePeriod(
        baseSnapshot.fiscalPeriods,
        periodSnap.exists ? (periodSnap.data() as FiscalPeriod) : null
      ),
      fabrics: mergeLiveFabrics(
        baseSnapshot.fabrics,
        fabSnaps.map((s) => (s.exists ? (s.data() as FabricItem) : null))
      ),
      stockBalances: mergeLiveBalances(
        baseSnapshot.stockBalances,
        balSnaps.map((s) => (s.exists ? (s.data() as StockBalance) : null))
      ),
    };

    const delta = orchestrateSaleVoidErpEffects(liveSnapshot, liveSale, cleanReason, {
      strictMissingBalance: true,
      allowMigrationSeed: false,
      ...(ovrInfo.claims
        ? {
            overrideMetadata: {
              approvedById: ovrInfo.claims.approverId,
              approvedByName: ovrInfo.claims.approverName,
              approvedByRole: ovrInfo.claims.approverRole,
              reason: cleanReason,
              overrideTokenId: ovrInfo.claims.overrideId,
            },
          }
        : {}),
    });

    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, 'sale_void');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    tx.set(saleRef, sanitizeFirestoreAdminData(delta.voidedSale), { merge: true });

    for (const fabId of uniqueFabIds) {
      const baseFab = liveSnapshot.fabrics.find((f) => f.id === fabId);
      if (baseFab) {
        tx.set(
          db.collection('fabrics').doc(fabId),
          sanitizeFirestoreAdminData(applyDeltaToFabricDoc(baseFab, delta.newBalances)),
          { merge: true }
        );
      }
    }

    const creditAmt = roundMoney(Number(liveSale.payments?.creditHandExchange || 0));
    if (creditAmt > 0) {
      if (custRef && custSnap?.exists) {
        const liveCust = custSnap.data() as Customer;
        tx.set(
          custRef,
          sanitizeFirestoreAdminData({
            ...liveCust,
            outstandingBalance: roundMoney(
              Math.max(0, Number(liveCust.outstandingBalance || 0) - creditAmt)
            ),
          }),
          { merge: true }
        );
      }
      if (creditAccRef && accSnap?.exists) {
        const liveAcc = accSnap.data() as CustomerCreditAccount;
        tx.set(
          creditAccRef,
          sanitizeFirestoreAdminData({
            ...liveAcc,
            outstandingBalance: roundMoney(
              Math.max(0, Number(liveAcc.outstandingBalance || 0) - creditAmt)
            ),
          }),
          { merge: true }
        );
      }
    }

    const cashNet = roundMoney(
      Math.max(0, Number(liveSale.payments?.cash || 0) - Number(liveSale.balanceGiven || 0))
    );
    if (cashNet > 0 && shiftRef && shiftSnap?.exists) {
      const liveShift = shiftSnap.data() as PosShift;
      tx.set(
        shiftRef,
        sanitizeFirestoreAdminData({
          ...liveShift,
          cashRefunds: roundMoney(Number(liveShift.cashRefunds || 0) + cashNet),
          expectedCashAtClose: roundMoney(Number(liveShift.expectedCashAtClose || 0) - cashNet),
        }),
        { merge: true }
      );
    }

    writeErpDeltaToAdminTx(db, tx, delta, idemKey, ovrInfo.claims, cleanReason);
    const extra = {
      voidedSale: delta.voidedSale,
      journalEntryId: delta.newJournalEntries[0]?.id,
      delta,
    };
    writeIdempotencyAppliedAdminTx(db, tx, idemKey, 'sale_void', liveSale.id, extra);

    return { status: 'applied' as const, resultDocId: liveSale.id, extra };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return res;
}

// ============================================================================
// 3. Authoritative Return / Exchange Transaction
// ============================================================================
export async function executeAdminFirestoreReturn(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const ret: ReturnExchangeRecord = body.returnRecord || body.ret;
  const {
    idempotencyKey,
    allowNegativeOverride,
    shiftUpdate,
    snapshot,
  } = body;

  if (!ret?.id || !isValidFirestoreDocId(ret.id) || !ret.locationId) {
    throw new Error('Valid returnRecord with id and locationId required.');
  }
  if (!userHasBranchAccess(session, ret.locationId)) {
    throw new Error(`BRANCH_SCOPE_DENIED: User cannot process return in branch ${ret.locationId}.`);
  }

  const idemKey = String(idempotencyKey || `ret_${ret.id}`);
  const requestHash = computeCanonicalPayloadHash({
    op: 'return',
    id: ret.id,
    originalSaleId: ret.originalSaleId || null,
    locationId: ret.locationId,
    totalRefundValue: Number(ret.totalRefundValue || 0),
    returnedItems: (ret.returnedItems || []).map((r) => ({
      fabricId: r.fabricId,
      variantId: r.variantId || 'base',
      quantity: Number(r.quantity || 0),
    })),
  });
  const coa = await resolveCoaForServerTx(db, snapshot?.coa);
  const baseSnapshot = buildServerSnapshot(session, coa, snapshot);
  const periodId = getPeriodId(ret.date);
  let consumedOverrideId: string | undefined;

  // Read prior returns for this original sale outside transaction (also tracked atomically on origSale doc)
  let priorReturnDocs: Array<Record<string, any>> = [];
  if (ret.originalSaleId) {
    try {
      const priorSnap = await db
        .collection('returns')
        .where('originalSaleId', '==', String(ret.originalSaleId))
        .get();
      priorReturnDocs = priorSnap.docs.map((d) => d.data() as Record<string, any>);
    } catch {
      priorReturnDocs = [];
    }
  }

  const res = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const settingsRef = db.collection('storeSettings').doc('global_config');
    const periodRef = db.collection('fiscalPeriods').doc(periodId);
    const origSaleRef = ret.originalSaleId
      ? db.collection('sales').doc(String(ret.originalSaleId))
      : null;
    const custRef = ret.customerId ? db.collection('customers').doc(String(ret.customerId)) : null;
    const creditAccRef = ret.customerId
      ? db.collection('customerCreditAccounts').doc(String(ret.customerId))
      : null;
    const shiftRef = shiftUpdate?.id ? db.collection('posShifts').doc(String(shiftUpdate.id)) : null;

    const allFabIds = Array.from(
      new Set([
        ...(ret.returnedItems || []).map((r) => r.fabricId).filter(Boolean),
        ...(ret.exchangeItems || []).map((e) => e.fabric?.id).filter(Boolean) as string[],
      ])
    );
    const balIds = Array.from(
      new Set([
        ...(ret.returnedItems || [])
          .filter((r) => r.fabricId)
          .map((r) =>
            makeStockBalanceId(
              r.fabricId,
              r.variantId || 'base',
              getDefaultWarehouseId(ret.locationId, 'returns')
            )
          ),
        ...(ret.exchangeItems || [])
          .filter((e) => e.fabric?.id)
          .map((e) =>
            makeStockBalanceId(
              e.fabric.id,
              e.selectedVariantId || 'base',
              getDefaultWarehouseId(ret.locationId, 'showroom')
            )
          ),
      ])
    );

    const [
      idemSnap,
      settingsSnap,
      periodSnap,
      origSaleSnap,
      custSnap,
      creditAccSnap,
      shiftSnap,
      fabSnaps,
      balSnaps,
      ovrInfo,
    ] = await Promise.all([
      tx.get(idemRef),
      tx.get(settingsRef),
      tx.get(periodRef),
      origSaleRef ? tx.get(origSaleRef) : Promise.resolve(null),
      custRef ? tx.get(custRef) : Promise.resolve(null),
      creditAccRef ? tx.get(creditAccRef) : Promise.resolve(null),
      shiftRef ? tx.get(shiftRef) : Promise.resolve(null),
      Promise.all(allFabIds.map((id) => tx.get(db.collection('fabrics').doc(id)))),
      Promise.all(balIds.map((id) => tx.get(db.collection('stockBalances').doc(id)))),
      verifyAndConsumeOverrideAdminTx(db, tx, session, {
        overrideToken,
        expectedAction: 'refund_return',
        branchId: ret.locationId,
        signingSecret,
        targetId: ret.originalSaleId ? String(ret.originalSaleId) : ret.id,
        amount: Number(ret.totalRefundValue || 0),
      }),
    ]);

    if (idemSnap.exists) {
      const existingData = idemSnap.data() || {};
      const existingHash = existingData.resultPayload?.__requestHash;
      if (existingHash && existingHash !== requestHash) {
        throw new RedTeamSecurityError(
          'IDEMPOTENCY_PAYLOAD_MISMATCH',
          'Idempotency key was already used with a different return payload.',
          409
        );
      }
      if (existingData.status === 'applied' || existingData.status === 'duplicate_ignored') {
        const cachedPayload = existingData.resultPayload || {};
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existingData.resultDocId || ret.id),
          extra: {
            ...cachedPayload,
            returnRecord: cachedPayload.returnRecord || ret,
          },
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate return request.');
    }

    const liveOrigSale = origSaleSnap?.exists
      ? (origSaleSnap.data() as SaleTransaction & {
          __cumulativeRefunded?: number;
          __cumulativeReturnedQty?: Record<string, number>;
        })
      : undefined;

    // Synthesize authoritative cumulative prior state if concurrent returns raced inside runTransaction
    const effectivePriorReturns = [...priorReturnDocs];
    if (liveOrigSale?.__cumulativeReturnedQty || Number(liveOrigSale?.__cumulativeRefunded || 0) > 0) {
      const alreadyTrackedIds = new Set(effectivePriorReturns.map((p) => p?.id));
      const synthItems = Object.entries(liveOrigSale?.__cumulativeReturnedQty || {}).map(([k, q]) => {
        const [fId, vId] = k.split('__');
        return { fabricId: fId, variantId: vId || 'base', quantity: Number(q || 0) };
      });
      if (!alreadyTrackedIds.has('__tx_cumulative__')) {
        // Use the MAX of doc-level cumulative tracker vs scanned priorReturnDocs to prevent race double-refunds
        const scanTotal = effectivePriorReturns
          .filter((p) => p && p.id !== ret.id)
          .reduce((acc, p) => acc + Math.max(0, Number(p.totalRefundValue || 0)), 0);
        const docTotal = Math.max(0, Number(liveOrigSale?.__cumulativeRefunded || 0));
        if (docTotal > scanTotal + 0.001) {
          effectivePriorReturns.length = 0;
          effectivePriorReturns.push({
            id: '__tx_cumulative__',
            totalRefundValue: docTotal,
            returnedItems: synthItems,
          });
        }
      }
    }

    const validated = validateAndBuildAuthoritativeReturn({
      rawReturn: ret as unknown as Record<string, any>,
      origSale: liveOrigSale || null,
      priorReturns: effectivePriorReturns,
      actorId: session.staffId,
      actorName: session.name || session.username,
      shiftId: shiftUpdate?.id ? String(shiftUpdate.id) : undefined,
    });
    const safeReturn = validated.sanitizedReturn;

    if (shiftRef) {
      if (!shiftSnap?.exists) {
        throw new RedTeamSecurityError('INVALID_SHIFT', `POS shift "${shiftUpdate.id}" does not exist.`, 400);
      }
      const liveShiftData = shiftSnap.data() as PosShift;
      if (liveShiftData.locationId && liveShiftData.locationId !== safeReturn.locationId) {
        throw new RedTeamSecurityError(
          'BRANCH_SCOPE_DENIED',
          `Shift "${shiftUpdate.id}" does not belong to branch "${safeReturn.locationId}".`,
          403
        );
      }
      if (liveShiftData.status === 'closed') {
        throw new RedTeamSecurityError('SHIFT_CLOSED', `POS shift "${shiftUpdate.id}" is already closed.`, 409);
      }
    }

    const storeAllowsNegative = parseStoreAllowsNegativeStock(
      settingsSnap.exists ? settingsSnap.data() : undefined
    );
    const allowNegative = Boolean(
      storeAllowsNegative ||
        (allowNegativeOverride &&
          (rolePermitsAction(session.role, 'stock_adjustment') || ovrInfo.claims))
    );

    const liveSnapshot: ErpLedgerContextSnapshot = {
      ...baseSnapshot,
      fiscalPeriods: mergeLivePeriod(
        baseSnapshot.fiscalPeriods,
        periodSnap.exists ? (periodSnap.data() as FiscalPeriod) : null
      ),
      fabrics: mergeLiveFabrics(
        baseSnapshot.fabrics,
        fabSnaps.map((s) => (s.exists ? (s.data() as FabricItem) : null))
      ),
      stockBalances: mergeLiveBalances(
        baseSnapshot.stockBalances,
        balSnaps.map((s) => (s.exists ? (s.data() as StockBalance) : null))
      ),
    };

    const delta = orchestrateReturnErpEffects(liveSnapshot, safeReturn, liveOrigSale, {
      allowNegativeStock: allowNegative,
      strictMissingBalance: true,
      allowMigrationSeed: false,
      ...(ovrInfo.claims
        ? {
            overrideMetadata: {
              approvedById: ovrInfo.claims.approverId,
              approvedByName: ovrInfo.claims.approverName,
              approvedByRole: ovrInfo.claims.approverRole,
              overrideTokenId: ovrInfo.claims.overrideId,
            },
          }
        : {}),
    });

    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, 'refund_return');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    tx.set(db.collection('returns').doc(safeReturn.id), sanitizeFirestoreAdminData(safeReturn));

    for (const fabId of allFabIds) {
      const baseFab = liveSnapshot.fabrics.find((f) => f.id === fabId);
      if (baseFab) {
        tx.set(
          db.collection('fabrics').doc(fabId),
          sanitizeFirestoreAdminData(applyDeltaToFabricDoc(baseFab, delta.newBalances)),
          { merge: true }
        );
      }
    }

    if (origSaleRef && origSaleSnap?.exists && liveOrigSale) {
      const nextCumQty: Record<string, number> = { ...(liveOrigSale.__cumulativeReturnedQty || {}) };
      for (const pr of effectivePriorReturns) {
        if (!pr || pr.id === safeReturn.id || pr.id === '__tx_cumulative__') continue;
        for (const pi of pr.returnedItems || []) {
          const k = `${pi.fabricId || pi.fabric?.id || ''}__${pi.variantId || pi.selectedVariantId || 'base'}`;
          nextCumQty[k] = roundQty(Math.max(Number(nextCumQty[k] || 0), Number(pi.quantity || 0)));
        }
      }
      for (const ri of safeReturn.returnedItems || []) {
        const k = `${ri.fabricId}__${ri.variantId || 'base'}`;
        nextCumQty[k] = roundQty(Number(nextCumQty[k] || 0) + Number(ri.quantity || 0));
      }
      const nextCumRefunded = roundMoney(
        Math.max(
          Number(liveOrigSale.__cumulativeRefunded || 0),
          effectivePriorReturns
            .filter((p) => p && p.id !== safeReturn.id)
            .reduce((acc, p) => acc + Math.max(0, Number(p.totalRefundValue || 0)), 0)
        ) + validated.serverTotalRefundValue
      );

      tx.set(
        origSaleRef,
        sanitizeFirestoreAdminData({
          returnStatus: validated.nextOrigReturnStatus,
          __cumulativeRefunded: nextCumRefunded,
          __cumulativeReturnedQty: nextCumQty,
        }),
        { merge: true }
      );
    }

    if (validated.derivedVoucher) {
      tx.set(
        db.collection('returnVouchers').doc(validated.derivedVoucher.id),
        sanitizeFirestoreAdminData(validated.derivedVoucher)
      );
    }

    if (validated.derivedCreditTx && safeReturn.customerId) {
      const creditAmt = validated.serverTotalRefundValue;
      let nextBal = 0;
      if (creditAccRef && creditAccSnap?.exists) {
        const liveAcc = creditAccSnap.data() as CustomerCreditAccount;
        nextBal = roundMoney(Math.max(0, Number(liveAcc.outstandingBalance || 0) - creditAmt));
        tx.set(
          creditAccRef,
          sanitizeFirestoreAdminData({
            ...liveAcc,
            outstandingBalance: nextBal,
          }),
          { merge: true }
        );
      }
      if (custRef && custSnap?.exists) {
        const liveCust = custSnap.data() as Customer;
        const nextCustBal = roundMoney(
          Math.max(0, Number(liveCust.outstandingBalance || 0) - creditAmt)
        );
        if (!creditAccSnap?.exists) nextBal = nextCustBal;
        tx.set(
          custRef,
          sanitizeFirestoreAdminData({
            outstandingBalance: nextCustBal,
          }),
          { merge: true }
        );
      }
      tx.set(
        db.collection('customerCreditTxs').doc(validated.derivedCreditTx.id),
        sanitizeFirestoreAdminData({
          ...validated.derivedCreditTx,
          balanceAfter: nextBal,
        })
      );
    }

    if (validated.derivedCashTx) {
      tx.set(
        db.collection('cashTransactions').doc(validated.derivedCashTx.id),
        sanitizeFirestoreAdminData(validated.derivedCashTx)
      );
      if (shiftRef && shiftSnap?.exists) {
        const liveShift = shiftSnap.data() as PosShift;
        const cashOutAmt = validated.derivedCashTx.amount;
        tx.set(
          shiftRef,
          sanitizeFirestoreAdminData({
            ...liveShift,
            cashRefunds: roundMoney(Number(liveShift.cashRefunds || 0) + cashOutAmt),
            expectedCashAtClose: roundMoney(Number(liveShift.expectedCashAtClose || 0) - cashOutAmt),
          }),
          { merge: true }
        );
      }
    }

    if (validated.derivedInterBranchSettlement) {
      tx.set(
        db.collection('interBranchSettlements').doc(validated.derivedInterBranchSettlement.id),
        sanitizeFirestoreAdminData(validated.derivedInterBranchSettlement)
      );
    }

    writeErpDeltaToAdminTx(db, tx, delta, idemKey, ovrInfo.claims);
    const extra = {
      returnRecord: safeReturn,
      issuedVoucher: validated.derivedVoucher,
      journalEntryId: delta.newJournalEntries[0]?.id,
      delta,
      __requestHash: requestHash,
    };
    writeIdempotencyAppliedAdminTx(db, tx, idemKey, 'return', safeReturn.id, extra);

    return { status: 'applied' as const, resultDocId: safeReturn.id, extra };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return res;
}

// ============================================================================
// 4. Authoritative Customer Credit Payment
// ============================================================================
export async function executeAdminFirestoreCustomerPayment(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const {
    txId,
    customerId,
    customerName,
    locationId,
    amount,
    paymentMode,
    referenceNumber,
    idempotencyKey,
    creditTx,
    creditAccountFallback,
    bankAccountId,
    cashTx,
    activeShift,
    chequeRecord,
    snapshot,
  } = body;

  if (!customerId || !locationId) {
    throw new Error('customerId, locationId, and positive amount are required.');
  }
  const payAmt = validatePositiveMoneyAmount(amount, 'payment amount');
  if (!userHasBranchAccess(session, locationId)) {
    throw new Error(`BRANCH_SCOPE_DENIED: Cannot collect customer credit for ${locationId}.`);
  }

  const paymentId = String(txId || creditTx?.id || `crpay_${Date.now()}`);
  const idemKey = String(idempotencyKey || `ar_pay_${paymentId}`);
  const requestHash = computeCanonicalPayloadHash({
    op: 'customer_credit_payment',
    customerId,
    locationId,
    amount: payAmt,
    paymentMode: paymentMode || 'cash',
  });
  const coa = await resolveCoaForServerTx(db, snapshot?.coa);
  const baseSnapshot = buildServerSnapshot(session, coa, snapshot);
  const txDate = creditTx?.date || new Date().toISOString();
  const periodId = getPeriodId(txDate);
  let consumedOverrideId: string | undefined;

  const res = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const periodRef = db.collection('fiscalPeriods').doc(periodId);
    const custRef = db.collection('customers').doc(String(customerId));
    const accRef = db.collection('customerCreditAccounts').doc(String(customerId));
    const bankRef = bankAccountId ? db.collection('bankAccounts').doc(String(bankAccountId)) : null;
    const shiftRef = activeShift?.id ? db.collection('posShifts').doc(String(activeShift.id)) : null;
    const chqGuardRef = chequeRecord?.chequeNumber
      ? db.collection('syncIdempotencyKeys').doc(`chq_num_${chequeRecord.chequeNumber}`)
      : null;

    const [idemSnap, periodSnap, custSnap, accSnap, bankSnap, shiftSnap, chqGuardSnap, ovrInfo] =
      await Promise.all([
        tx.get(idemRef),
        tx.get(periodRef),
        tx.get(custRef),
        tx.get(accRef),
        bankRef ? tx.get(bankRef) : Promise.resolve(null),
        shiftRef ? tx.get(shiftRef) : Promise.resolve(null),
        chqGuardRef ? tx.get(chqGuardRef) : Promise.resolve(null),
        verifyAndConsumeOverrideAdminTx(db, tx, session, {
          overrideToken,
          expectedAction: 'cash_operation',
          branchId: locationId,
          signingSecret,
          targetId: String(customerId),
          amount: payAmt,
        }),
      ]);

    if (idemSnap.exists) {
      const existing = idemSnap.data() || {};
      const existingHash = existing.resultPayload?.__requestHash;
      if (existingHash && existingHash !== requestHash) {
        throw new RedTeamSecurityError(
          'IDEMPOTENCY_PAYLOAD_MISMATCH',
          'Idempotency key was already used with a different payment payload.',
          409
        );
      }
      if (existing.status === 'applied' || existing.status === 'duplicate_ignored') {
        const cachedPayload = existing.resultPayload || {};
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existing.resultDocId || paymentId),
          extra: {
            ...cachedPayload,
            creditTx: cachedPayload.creditTx || creditTx,
          },
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate AR payment request.');
    }

    if (bankRef && bankSnap?.exists) {
      const liveBankLoc = String((bankSnap.data() as any)?.locationId || '').trim();
      if (liveBankLoc && liveBankLoc !== locationId && !userHasBranchAccess(session, liveBankLoc)) {
        throw new RedTeamSecurityError(
          'BRANCH_SCOPE_DENIED',
          `Bank account "${bankAccountId}" does not belong to branch "${locationId}".`,
          403
        );
      }
    }

    if (shiftRef) {
      if (!shiftSnap?.exists) {
        throw new RedTeamSecurityError('INVALID_SHIFT', `POS shift "${activeShift.id}" does not exist.`, 400);
      }
      const liveShift = shiftSnap.data() as PosShift;
      if (liveShift.locationId && liveShift.locationId !== locationId) {
        throw new RedTeamSecurityError(
          'BRANCH_SCOPE_DENIED',
          `POS shift "${activeShift.id}" does not belong to branch "${locationId}".`,
          403
        );
      }
      if (liveShift.status === 'closed') {
        throw new RedTeamSecurityError('SHIFT_CLOSED', `POS shift "${activeShift.id}" is already closed.`, 409);
      }
    }

    if (chqGuardSnap?.exists && chqGuardSnap.data()?.resultDocId !== chequeRecord?.id) {
      throw new Error(`DUPLICATE_CHEQUE: Cheque #${chequeRecord?.chequeNumber} is already recorded.`);
    }

    const liveSnapshot: ErpLedgerContextSnapshot = {
      ...baseSnapshot,
      fiscalPeriods: mergeLivePeriod(
        baseSnapshot.fiscalPeriods,
        periodSnap.exists ? (periodSnap.data() as FiscalPeriod) : null
      ),
    };

    const delta = orchestrateCustomerPaymentErpEffects(liveSnapshot, {
      txId: paymentId,
      customerId,
      customerName: customerName || 'Customer',
      locationId,
      date: txDate,
      amount: payAmt,
      paymentMode: paymentMode || 'cash',
      referenceNumber,
    });

    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, 'cash_operation');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    const accBase = accSnap.exists
      ? (accSnap.data() as CustomerCreditAccount)
      : creditAccountFallback || null;
    if (accSnap.exists) {
      const liveAccBal = roundMoney(Number((accSnap.data() as CustomerCreditAccount).outstandingBalance || 0));
      if (payAmt > liveAccBal + 0.01) {
        throw new RedTeamSecurityError(
          'OVERPAYMENT_NOT_ALLOWED',
          `Payment (${payAmt.toFixed(2)}) exceeds customer outstanding AR balance (${liveAccBal.toFixed(2)}).`,
          400
        );
      }
    } else if (custSnap.exists) {
      const liveCustBal = roundMoney(Number((custSnap.data() as Customer).outstandingBalance || 0));
      if (payAmt > liveCustBal + 0.01) {
        throw new RedTeamSecurityError(
          'OVERPAYMENT_NOT_ALLOWED',
          `Payment (${payAmt.toFixed(2)}) exceeds customer outstanding balance (${liveCustBal.toFixed(2)}).`,
          400
        );
      }
    }
    const nextAccBal = accBase
      ? roundMoney(Math.max(0, Number(accBase.outstandingBalance || 0) - payAmt))
      : 0;

    const finalCreditTx: CustomerCreditTransaction = {
      id: String(creditTx?.id || paymentId),
      customerId: String(customerId),
      locationId,
      amount: payAmt,
      type: 'payment_received',
      date: txDate,
      paymentMode: paymentMode || 'cash',
      referenceNumber: referenceNumber || paymentId,
      balanceAfter: nextAccBal,
      createdBy: session.name || session.username,
    } as unknown as CustomerCreditTransaction;

    tx.set(
      db.collection('customerCreditTxs').doc(finalCreditTx.id),
      sanitizeFirestoreAdminData(finalCreditTx)
    );

    if (custSnap.exists) {
      const liveCust = custSnap.data() as Customer;
      tx.set(
        custRef,
        sanitizeFirestoreAdminData({
          ...liveCust,
          outstandingBalance: roundMoney(
            Math.max(0, Number(liveCust.outstandingBalance || 0) - payAmt)
          ),
        }),
        { merge: true }
      );
    }

    if (accBase) {
      tx.set(
        accRef,
        sanitizeFirestoreAdminData({
          ...accBase,
          totalPaymentsReceived: roundMoney(Number(accBase.totalPaymentsReceived || 0) + payAmt),
          outstandingBalance: nextAccBal,
          lastPaymentDate: txDate,
          lastPaymentAmount: payAmt,
        }),
        { merge: true }
      );
    }

    if (bankRef && bankSnap?.exists) {
      const liveBank = bankSnap.data() as BankAccount;
      tx.set(
        bankRef,
        sanitizeFirestoreAdminData({
          ...liveBank,
          currentBalance: roundMoney(Number(liveBank.currentBalance || 0) + payAmt),
        }),
        { merge: true }
      );
    }

    if ((paymentMode || 'cash') === 'cash') {
      const safeCashId =
        cashTx?.id && isValidFirestoreDocId(cashTx.id) ? String(cashTx.id) : `ctx_crpay_${paymentId}`;
      tx.set(
        db.collection('cashTransactions').doc(safeCashId),
        sanitizeFirestoreAdminData({
          id: safeCashId,
          locationId,
          shiftId: activeShift?.id ? String(activeShift.id) : undefined,
          type: 'cash_in',
          category: 'credit_payment',
          amount: payAmt,
          description: `AR Payment ${referenceNumber || paymentId}`,
          referenceId: paymentId,
          paymentMode: 'cash',
          handledBy: session.name || session.username,
          performedBy: session.name || session.username,
          operatorId: session.staffId,
          date: txDate,
        })
      );
      if (shiftRef && shiftSnap?.exists) {
        const liveShift = shiftSnap.data() as PosShift;
        tx.set(
          shiftRef,
          sanitizeFirestoreAdminData({
            ...liveShift,
            nonSaleCashIn: roundMoney(Number(liveShift.nonSaleCashIn || 0) + payAmt),
            expectedCashAtClose: roundMoney(Number(liveShift.expectedCashAtClose || 0) + payAmt),
          }),
          { merge: true }
        );
      }
    }

    if (chequeRecord?.id && isValidFirestoreDocId(chequeRecord.id)) {
      const safeCheque = buildServerVerifiedChequeRecord({
        rawCheque: chequeRecord,
        authoritativeAmount: payAmt,
        locationId,
        partyId: String(customerId),
        partyName: String(customerName || 'Customer'),
        expectedType: 'received',
      });
      tx.set(
        db.collection('cheques').doc(safeCheque.id),
        sanitizeFirestoreAdminData(safeCheque)
      );
      if (chqGuardRef) {
        writeIdempotencyAppliedAdminTx(
          db,
          tx,
          `chq_num_${safeCheque.chequeNumber}`,
          'cheque_unique',
          safeCheque.id
        );
      }
    }

    writeErpDeltaToAdminTx(db, tx, delta, idemKey, ovrInfo.claims);
    const extra = {
      creditTx: finalCreditTx,
      journalEntryId: delta.newJournalEntries[0]?.id,
      amount: payAmt,
      delta,
      __requestHash: requestHash,
    };
    writeIdempotencyAppliedAdminTx(
      db,
      tx,
      idemKey,
      'customer_credit_payment',
      finalCreditTx.id,
      extra
    );

    return { status: 'applied' as const, resultDocId: finalCreditTx.id, extra };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return res;
}

// ============================================================================
// 5. Authoritative Manual Stock Adjustment
// ============================================================================
export async function executeAdminFirestoreStockAdjust(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const {
    fabricId,
    variantId,
    branchId,
    warehouseLocationId,
    deltaQty,
    unitCost,
    movementType,
    reason,
    allowNegativeOverride,
    idempotencyKey,
    snapshot,
  } = body;

  if (!fabricId || !branchId || !Number.isFinite(Number(deltaQty)) || Number(deltaQty) === 0) {
    throw new Error('fabricId, branchId, and non-zero finite deltaQty are required.');
  }
  if (!userHasBranchAccess(session, branchId)) {
    throw new Error(`BRANCH_SCOPE_DENIED: Cannot adjust stock for branch ${branchId}.`);
  }

  const whId = warehouseLocationId || getDefaultWarehouseId(branchId, 'showroom');
  const cleanVariant = variantId || 'base';
  const balId = makeStockBalanceId(fabricId, cleanVariant, whId);
  const idemKey = String(idempotencyKey || `adj_${fabricId}_${cleanVariant}_${Date.now()}`);
  const coa = await resolveCoaForServerTx(db, snapshot?.coa);
  const baseSnapshot = buildServerSnapshot(session, coa, snapshot);
  const periodId = getPeriodId();
  let consumedOverrideId: string | undefined;

  const res = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const settingsRef = db.collection('storeSettings').doc('global_config');
    const periodRef = db.collection('fiscalPeriods').doc(periodId);
    const fabRef = db.collection('fabrics').doc(fabricId);
    const balRef = db.collection('stockBalances').doc(balId);

    const [idemSnap, settingsSnap, periodSnap, fabSnap, balSnap, ovrInfo] = await Promise.all([
      tx.get(idemRef),
      tx.get(settingsRef),
      tx.get(periodRef),
      tx.get(fabRef),
      tx.get(balRef),
      verifyAndConsumeOverrideAdminTx(db, tx, session, {
        overrideToken,
        expectedAction: 'stock_adjustment',
        branchId,
        signingSecret,
      }),
    ]);

    if (idemSnap.exists) {
      const existing = idemSnap.data() || {};
      if (existing.status === 'applied' || existing.status === 'duplicate_ignored') {
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existing.resultDocId || balId),
          extra: existing.resultPayload || {},
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate stock adjustment request.');
    }

    const storeAllowsNegative = parseStoreAllowsNegativeStock(
      settingsSnap.exists ? settingsSnap.data() : undefined
    );
    const canOverrideNegative = Boolean(
      allowNegativeOverride &&
        (rolePermitsAction(session.role, 'stock_adjustment') || ovrInfo.claims)
    );
    const allowNegative = storeAllowsNegative || canOverrideNegative;

    const liveSnapshot: ErpLedgerContextSnapshot = {
      ...baseSnapshot,
      fiscalPeriods: mergeLivePeriod(
        baseSnapshot.fiscalPeriods,
        periodSnap.exists ? (periodSnap.data() as FiscalPeriod) : null
      ),
      fabrics: mergeLiveFabrics(
        baseSnapshot.fabrics,
        fabSnap.exists ? [fabSnap.data() as FabricItem] : []
      ),
      stockBalances: mergeLiveBalances(
        baseSnapshot.stockBalances,
        balSnap.exists ? [balSnap.data() as StockBalance] : []
      ),
    };

    // Round 4 P0: Enforce warehouseLocationId -> branchId ownership
    await verifyWarehouseInAdminTx(db, tx, whId, branchId);
    if (balSnap.exists) {
      const existingBalBranch = String((balSnap.data() as any)?.branchId || '').trim();
      if (existingBalBranch && existingBalBranch !== branchId) {
        throw new RedTeamSecurityError(
          'WAREHOUSE_BRANCH_MISMATCH',
          `Stock balance "${balId}" belongs to branch "${existingBalBranch}", not "${branchId}".`,
          403
        );
      }
    }

    // Round 4 P1: Guard positive stock adjustment unit cost against absurd/unapproved valuation
    let effectiveUnitCost = unitCost !== undefined ? Number(unitCost) : undefined;
    if (Number(deltaQty) > 0) {
      const liveFabData = fabSnap.exists ? (fabSnap.data() as FabricItem) : undefined;
      const liveBalData = balSnap.exists ? (balSnap.data() as StockBalance) : undefined;
      const existingAvgCost = Number(liveBalData?.avgUnitCost ?? liveFabData?.costPrice ?? 0);
      const isManager =
        MANAGER_OR_ADMIN_ROLES.has(session.role) ||
        session.role === 'inventory_manager' ||
        session.role === 'accountant';
      effectiveUnitCost = validatePositiveAdjustmentUnitCost({
        existingAvgCost,
        clientUnitCost: effectiveUnitCost,
        hasOverride: Boolean(ovrInfo.claims),
        isManagerOrAbove: isManager,
      });
    }

    const delta = orchestrateManualStockAdjustmentErpEffects(liveSnapshot, {
      fabricId,
      variantId: cleanVariant,
      branchId,
      warehouseLocationId: whId,
      deltaQty: Number(deltaQty),
      unitCost: effectiveUnitCost,
      movementType: (movementType || 'stock_adjustment') as StockMovementType,
      reason: reason || 'Manual stock adjustment',
      allowNegativeStock: allowNegative,
      idempotencyKey: idemKey,
    });

    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, 'stock_adjustment');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    const baseFab = liveSnapshot.fabrics.find((f) => f.id === fabricId);
    if (baseFab) {
      tx.set(
        fabRef,
        sanitizeFirestoreAdminData(applyDeltaToFabricDoc(baseFab, delta.newBalances)),
        { merge: true }
      );
    }

    writeErpDeltaToAdminTx(db, tx, delta, idemKey, ovrInfo.claims, reason);
    const mov = delta.newMovements[0];
    const bal = delta.newBalances[0];
    const extra = {
      unitCostAtEvent: mov?.unitCostAtEvent,
      totalCostImpact: mov?.totalCostImpact,
      balanceAfter: bal?.onHandQty,
      journalEntryId: delta.newJournalEntries[0]?.id,
      delta,
    };
    writeIdempotencyAppliedAdminTx(
      db,
      tx,
      idemKey,
      'stock_adjustment',
      mov?.id || balId,
      extra
    );

    return { status: 'applied' as const, resultDocId: mov?.id || balId, extra };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return res;
}

// ============================================================================
// 6. Authoritative Transfer Dispatch (DR 1210 / CR 1200)
// ============================================================================
export async function executeAdminFirestoreTransferDispatch(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const stn: StockTransferNote = body.stn || {
    id: body.transferId,
    stnNumber: body.stnNumber || body.transferId,
    fromLocationId: body.fromBranchId,
    toLocationId: body.toBranchId,
    items: body.items || [],
  };
  const colName: 'stockTransferNotes' | 'stockTransfers' =
    body.collectionName === 'stockTransfers' ? 'stockTransfers' : 'stockTransferNotes';
  const fromLoc = stn.fromLocationId || stn.sourceLocationId || '';
  if (!stn?.id || !fromLoc || !Array.isArray(stn.items) || stn.items.length === 0) {
    throw new Error('transferId, fromBranchId, and non-empty items[] required.');
  }
  if (!userHasBranchAccess(session, fromLoc)) {
    throw new Error(`BRANCH_SCOPE_DENIED: Cannot dispatch transfer from branch ${fromLoc}.`);
  }

  const idemKey = String(body.idempotencyKey || `stn_dispatch_${stn.id}`);
  const coa = await resolveCoaForServerTx(db, body.snapshot?.coa);
  const baseSnapshot = buildServerSnapshot(session, coa, body.snapshot);
  const periodId = getPeriodId(stn.dispatchDate || stn.date);
  let consumedOverrideId: string | undefined;

  const res = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const settingsRef = db.collection('storeSettings').doc('global_config');
    const stnRef = db.collection(colName).doc(stn.id);
    const periodRef = db.collection('fiscalPeriods').doc(periodId);
    const fabIds = Array.from(new Set(stn.items.map((i) => i.fabricId).filter(Boolean)));
    const balIds = fabIds.map((id) =>
      makeStockBalanceId(id, 'base', getDefaultWarehouseId(fromLoc, 'showroom'))
    );

    const [idemSnap, settingsSnap, stnSnap, periodSnap, fabSnaps, balSnaps, ovrInfo] =
      await Promise.all([
        tx.get(idemRef),
        tx.get(settingsRef),
        tx.get(stnRef),
        tx.get(periodRef),
        Promise.all(fabIds.map((id) => tx.get(db.collection('fabrics').doc(id)))),
        Promise.all(balIds.map((id) => tx.get(db.collection('stockBalances').doc(id)))),
        verifyAndConsumeOverrideAdminTx(db, tx, session, {
          overrideToken,
          expectedAction: 'transfer_dispatch',
          branchId: fromLoc,
          signingSecret,
        }),
      ]);

    if (idemSnap.exists) {
      const existing = idemSnap.data() || {};
      if (existing.status === 'applied' || existing.status === 'duplicate_ignored') {
        const cachedPayload = existing.resultPayload || {};
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existing.resultDocId || stn.id),
          extra: {
            ...cachedPayload,
            updatedStn: cachedPayload.updatedStn || stn,
          },
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate transfer dispatch request.');
    }

    const existingStnData = stnSnap.exists ? (stnSnap.data() as StockTransferNote) : undefined;
    if (existingStnData) {
      const authOrigin = String(existingStnData.fromLocationId || existingStnData.sourceLocationId || '');
      if (authOrigin && authOrigin !== String(fromLoc)) {
        throw new RedTeamSecurityError(
          'TRANSFER_ORIGIN_MISMATCH',
          `Spoofed origin branch "${fromLoc}" does not match authoritative transfer origin "${authOrigin}".`,
          403
        );
      }
      if (existingStnData.inTransitDispatched) {
        throw new Error(
          `ALREADY_DISPATCHED: Transfer ${stn.stnNumber || stn.id} has already been dispatched.`
        );
      }
      if (['confirmed_received', 'received', 'cancelled'].includes(String(existingStnData.status || ''))) {
        throw new Error(
          `ALREADY_CLOSED: Transfer ${stn.stnNumber || stn.id} is in status "${existingStnData.status}".`
        );
      }
    }

    const storeAllowsNegative = parseStoreAllowsNegativeStock(
      settingsSnap.exists ? settingsSnap.data() : undefined
    );
    const allowNegative = Boolean(
      storeAllowsNegative ||
        (body.allowNegativeOverride &&
          (rolePermitsAction(session.role, 'stock_adjustment') || Boolean(ovrInfo.claims)))
    );

    const toLoc = stn.toLocationId || stn.destinationLocationId || '';
    const liveStn: StockTransferNote = existingStnData
      ? {
          ...existingStnData,
          inTransitDispatched: Boolean(existingStnData.inTransitDispatched),
        }
      : {
          id: stn.id,
          stnNumber: stn.stnNumber || stn.id,
          fromLocationId: fromLoc,
          sourceLocationId: fromLoc,
          toLocationId: toLoc,
          destinationLocationId: toLoc,
          date: stn.date || new Date().toISOString().slice(0, 10),
          items: stn.items,
          totalMeters: (stn.items || []).reduce((s, it) => s + Number(it.metersToTransfer ?? it.metersTransferred ?? 0), 0),
          status: 'packed',
          inTransitDispatched: false,
        };

    const liveSnapshot: ErpLedgerContextSnapshot = {
      ...baseSnapshot,
      fiscalPeriods: mergeLivePeriod(
        baseSnapshot.fiscalPeriods,
        periodSnap.exists ? (periodSnap.data() as FiscalPeriod) : null
      ),
      fabrics: mergeLiveFabrics(
        baseSnapshot.fabrics,
        fabSnaps.map((s) => (s.exists ? (s.data() as FabricItem) : null))
      ),
      stockBalances: mergeLiveBalances(
        baseSnapshot.stockBalances,
        balSnaps.map((s) => (s.exists ? (s.data() as StockBalance) : null))
      ),
    };

    const delta = orchestrateTransferDispatchErpEffects(liveSnapshot, liveStn, {
      allowNegativeStock: allowNegative,
      strictMissingBalance: true,
      allowMigrationSeed: false,
    });

    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, 'transfer_dispatch');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    tx.set(stnRef, sanitizeFirestoreAdminData(delta.updatedStn), { merge: true });
    for (const fabId of fabIds) {
      const baseFab = liveSnapshot.fabrics.find((f) => f.id === fabId);
      if (baseFab) {
        tx.set(
          db.collection('fabrics').doc(fabId),
          sanitizeFirestoreAdminData(applyDeltaToFabricDoc(baseFab, delta.newBalances)),
          { merge: true }
        );
      }
    }

    writeErpDeltaToAdminTx(db, tx, delta, idemKey, ovrInfo.claims);
    const extra = {
      updatedStn: delta.updatedStn,
      totalTransferCost: delta.updatedStn.inTransitTotalCost,
      stampedItems: delta.updatedStn.items,
      journalEntryId: delta.newJournalEntries[0]?.id,
      delta,
    };
    writeIdempotencyAppliedAdminTx(db, tx, idemKey, 'stock_transfer', stn.id, extra);

    return { status: 'applied' as const, resultDocId: stn.id, extra };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return res;
}

// ============================================================================
// 7. Authoritative Transfer Receipt
// ============================================================================
export async function executeAdminFirestoreTransferReceipt(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const stn: StockTransferNote = body.stn || {
    id: body.transferId,
    stnNumber: body.stnNumber || body.transferId,
    fromLocationId: body.fromBranchId,
    toLocationId: body.toBranchId,
    items: body.items || [],
  };
  const colName: 'stockTransferNotes' | 'stockTransfers' =
    body.collectionName === 'stockTransfers' ? 'stockTransfers' : 'stockTransferNotes';
  const fromLoc = stn.fromLocationId || stn.sourceLocationId || '';
  const toLoc = stn.toLocationId || stn.destinationLocationId || '';
  const verifiedItems = body.verifiedItems;

  if (!stn?.id || !toLoc) {
    throw new Error('transferId and toBranchId are required.');
  }
  if (!userHasBranchAccess(session, toLoc)) {
    throw new Error(`BRANCH_SCOPE_DENIED: Cannot confirm transfer receipt at branch ${toLoc}.`);
  }

  const idemKey = String(body.idempotencyKey || `stn_receive_${stn.id}`);
  const coa = await resolveCoaForServerTx(db, body.snapshot?.coa);
  const baseSnapshot = buildServerSnapshot(session, coa, body.snapshot);
  const periodId = getPeriodId();
  let consumedOverrideId: string | undefined;

  const res = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const stnRef = db.collection(colName).doc(stn.id);
    const periodRef = db.collection('fiscalPeriods').doc(periodId);
    const fabIds = Array.from(new Set((stn.items || []).map((i) => i.fabricId).filter(Boolean)));
    const outBalIds = fromLoc
      ? fabIds.map((id) =>
          makeStockBalanceId(id, 'base', getDefaultWarehouseId(fromLoc, 'showroom'))
        )
      : [];
    const inBalIds = fabIds.map((id) =>
      makeStockBalanceId(id, 'base', getDefaultWarehouseId(toLoc, 'showroom'))
    );

    const [idemSnap, stnSnap, periodSnap, fabSnaps, outBalSnaps, inBalSnaps, ovrInfo] =
      await Promise.all([
        tx.get(idemRef),
        tx.get(stnRef),
        tx.get(periodRef),
        Promise.all(fabIds.map((id) => tx.get(db.collection('fabrics').doc(id)))),
        Promise.all(outBalIds.map((id) => tx.get(db.collection('stockBalances').doc(id)))),
        Promise.all(inBalIds.map((id) => tx.get(db.collection('stockBalances').doc(id)))),
        verifyAndConsumeOverrideAdminTx(db, tx, session, {
          overrideToken,
          expectedAction: 'transfer_receive',
          branchId: toLoc,
          signingSecret,
        }),
      ]);

    if (idemSnap.exists) {
      const existing = idemSnap.data() || {};
      if (existing.status === 'applied' || existing.status === 'duplicate_ignored') {
        const cachedPayload = existing.resultPayload || {};
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existing.resultDocId || stn.id),
          extra: {
            ...cachedPayload,
            updatedStn: cachedPayload.updatedStn || stn,
          },
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate transfer receipt request.');
    }

    const existingStn = stnSnap.exists ? (stnSnap.data() as StockTransferNote) : undefined;
    if (existingStn) {
      if (['confirmed_received', 'received'].includes(String(existingStn.status || ''))) {
        throw new Error(
          `ALREADY_RECEIVED: Transfer ${stn.stnNumber || stn.id} has already been confirmed received.`
        );
      }
      if (existingStn.status === 'cancelled') {
        throw new Error(`ALREADY_CLOSED: Transfer ${stn.stnNumber || stn.id} was cancelled.`);
      }
      if (String(existingStn.status || '') === 'pending' && !existingStn.inTransitDispatched) {
        throw new RedTeamSecurityError(
          'TRANSFER_NOT_DISPATCHED',
          `Transfer ${stn.stnNumber || stn.id} has not been dispatched yet and cannot be received.`,
          409
        );
      }
    }

    const liveStn: StockTransferNote = existingStn ? { ...existingStn } : stn;
    const liveSnapshot: ErpLedgerContextSnapshot = {
      ...baseSnapshot,
      fiscalPeriods: mergeLivePeriod(
        baseSnapshot.fiscalPeriods,
        periodSnap.exists ? (periodSnap.data() as FiscalPeriod) : null
      ),
      fabrics: mergeLiveFabrics(
        baseSnapshot.fabrics,
        fabSnaps.map((s) => (s.exists ? (s.data() as FabricItem) : null))
      ),
      stockBalances: mergeLiveBalances(
        baseSnapshot.stockBalances,
        [...outBalSnaps, ...inBalSnaps].map((s) => (s.exists ? (s.data() as StockBalance) : null))
      ),
    };

    const delta = orchestrateTransferReceiptErpEffects(liveSnapshot, liveStn, verifiedItems);
    const mergedStn: StockTransferNote = {
      ...delta.updatedStn,
    };

    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, 'transfer_receive');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    tx.set(stnRef, sanitizeFirestoreAdminData(mergedStn), { merge: true });
    for (const fabId of fabIds) {
      const baseFab = liveSnapshot.fabrics.find((f) => f.id === fabId);
      if (baseFab) {
        tx.set(
          db.collection('fabrics').doc(fabId),
          sanitizeFirestoreAdminData(applyDeltaToFabricDoc(baseFab, delta.newBalances)),
          { merge: true }
        );
      }
    }

    writeErpDeltaToAdminTx(db, tx, delta, idemKey, ovrInfo.claims);
    const extra = {
      updatedStn: mergedStn,
      journalEntryId: delta.newJournalEntries[0]?.id,
      delta,
    };
    writeIdempotencyAppliedAdminTx(db, tx, idemKey, 'stock_transfer', stn.id, extra);

    return { status: 'applied' as const, resultDocId: stn.id, extra };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return res;
}

// ============================================================================
// 8. Authoritative GRN Receipt (AVCO + GRNI JE + PO status)
// ============================================================================
export async function executeAdminFirestoreGrn(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const grn: GoodsReceivedNote = body.grn;
  if (!grn?.id || !isValidFirestoreDocId(grn.id) || !grn.locationId || !Array.isArray(grn.items)) {
    throw new Error('Valid GRN payload with id, locationId, and items[] required.');
  }
  if (!userHasBranchAccess(session, grn.locationId)) {
    throw new Error(`BRANCH_SCOPE_DENIED: Cannot receive GRN in branch ${grn.locationId}.`);
  }

  const idemKey = String(body.idempotencyKey || `grn_${grn.id}`);
  const coa = await resolveCoaForServerTx(db, body.snapshot?.coa);
  const baseSnapshot = buildServerSnapshot(session, coa, body.snapshot);
  const periodId = getPeriodId(grn.date);
  let consumedOverrideId: string | undefined;

  const res = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const periodRef = db.collection('fiscalPeriods').doc(periodId);
    const poRef = grn.purchaseOrderId
      ? db.collection('inwardPurchaseOrders').doc(String(grn.purchaseOrderId))
      : null;
    const fabIds = Array.from(
      new Set((grn.items || []).map((i) => i.fabricIdTarget || i.fabricId).filter(Boolean) as string[])
    );
    const balIds = fabIds.map((fid) =>
      makeStockBalanceId(fid, 'base', getDefaultWarehouseId(grn.locationId, 'back_store'))
    );

    const [idemSnap, periodSnap, poSnap, fabSnaps, balSnaps, ovrInfo] = await Promise.all([
      tx.get(idemRef),
      tx.get(periodRef),
      poRef ? tx.get(poRef) : Promise.resolve(null),
      Promise.all(fabIds.map((id) => tx.get(db.collection('fabrics').doc(id)))),
      Promise.all(balIds.map((id) => tx.get(db.collection('stockBalances').doc(id)))),
      verifyAndConsumeOverrideAdminTx(db, tx, session, {
        overrideToken,
        expectedAction: 'grn_receive',
        branchId: grn.locationId,
        signingSecret,
      }),
    ]);

    if (idemSnap.exists) {
      const existing = idemSnap.data() || {};
      if (existing.status === 'applied' || existing.status === 'duplicate_ignored') {
        const cachedPayload = existing.resultPayload || {};
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existing.resultDocId || grn.id),
          extra: {
            ...cachedPayload,
            grn: cachedPayload.grn || grn,
          },
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate GRN request.');
    }

    // Round 4 P0: Enforce warehouseLocationId -> branchId ownership if supplied
    const grnWhId = String((grn as any).warehouseLocationId || getDefaultWarehouseId(grn.locationId, 'back_store')).trim();
    await verifyWarehouseInAdminTx(db, tx, grnWhId, grn.locationId);

    // Round 4 P1: Never trust client-supplied body.linkedPo fallback!
    const livePo = poSnap?.exists ? (poSnap.data() as InwardPurchaseOrder) : undefined;
    if (grn.purchaseOrderId && !livePo) {
      throw new RedTeamSecurityError(
        'PO_NOT_FOUND',
        `Purchase order "${grn.purchaseOrderId}" not found.`,
        404
      );
    }

    const authoritativePoUnitCosts = livePo
      ? validateGrnAgainstAuthoritativePo({
          grn: grn as unknown as Record<string, any>,
          po: livePo as unknown as Record<string, any>,
        })
      : new Map<string, number>();

    // Apply authoritative PO unit costs so client cannot spoof inventory valuation
    const serverGrn: GoodsReceivedNote = livePo
      ? {
          ...grn,
          items: (grn.items || []).map((item) => {
            const key = String(item.poItemId || item.fabricIdTarget || item.fabricId || '');
            const fabKey = String(item.fabricIdTarget || item.fabricId || '');
            const authCost =
              authoritativePoUnitCosts.get(key) ?? authoritativePoUnitCosts.get(fabKey);
            return authCost !== undefined && Number.isFinite(authCost)
              ? { ...item, unitCostRate: authCost }
              : item;
          }),
        }
      : grn;

    const liveSnapshot: ErpLedgerContextSnapshot = {
      ...baseSnapshot,
      fiscalPeriods: mergeLivePeriod(
        baseSnapshot.fiscalPeriods,
        periodSnap.exists ? (periodSnap.data() as FiscalPeriod) : null
      ),
      fabrics: mergeLiveFabrics(
        baseSnapshot.fabrics,
        fabSnaps.map((s) => (s.exists ? (s.data() as FabricItem) : null))
      ),
      stockBalances: mergeLiveBalances(
        baseSnapshot.stockBalances,
        balSnaps.map((s) => (s.exists ? (s.data() as StockBalance) : null))
      ),
    };

    const delta = orchestrateGrnErpEffects(liveSnapshot, serverGrn);
    const computedAcceptedAmount = roundMoney(
      delta.newMovements.reduce((s, m) => s + Math.abs(Number(m.totalCostImpact || 0)), 0)
    );
    const persistedGrn: GoodsReceivedNote = {
      ...serverGrn,
      status: 'verified_stocked',
      totalAcceptedAmount: computedAcceptedAmount,
    };

    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, 'grn_receive');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    tx.set(db.collection('goodsReceivedNotes').doc(grn.id), sanitizeFirestoreAdminData(persistedGrn));

    for (const fabId of fabIds) {
      const baseFab = liveSnapshot.fabrics.find((f) => f.id === fabId);
      if (baseFab) {
        const updatedFab = applyDeltaToFabricDoc(baseFab, delta.newBalances);
        const matchedBal = delta.newBalances.find((b) => b.fabricId === fabId);
        tx.set(
          db.collection('fabrics').doc(fabId),
          sanitizeFirestoreAdminData({
            ...updatedFab,
            ...(matchedBal ? { costPrice: matchedBal.avgUnitCost } : {}),
          }),
          { merge: true }
        );
      }
    }

    let updatedPo: InwardPurchaseOrder | undefined;
    if (poRef && livePo) {
      let allReceived = true;
      let anyReceived = false;
      const nextItems = (livePo.items || []).map((pi) => {
        const match = (grn.items || []).find(
          (gi) =>
            gi.poItemId === pi.id ||
            gi.fabricIdTarget === pi.fabricId ||
            gi.fabricId === pi.fabricId
        );
        const added = Number(match?.acceptedMeters || 0);
        const nextRecv = roundQty(Number(pi.receivedMeters || 0) + added);
        if (nextRecv > 0) anyReceived = true;
        if (nextRecv + 0.001 < Number(pi.orderedMeters || 0)) allReceived = false;
        return { ...pi, receivedMeters: nextRecv };
      });
      const nextStatus: InwardPurchaseOrder['status'] = allReceived
        ? 'fully_received'
        : anyReceived
        ? 'partially_received'
        : livePo.status;
      updatedPo = { ...livePo, items: nextItems, status: nextStatus };
      tx.set(poRef, sanitizeFirestoreAdminData(updatedPo), { merge: true });
    }

    writeErpDeltaToAdminTx(db, tx, delta, idemKey, ovrInfo.claims);
    const extra = {
      grn: persistedGrn,
      updatedPo,
      journalEntryId: delta.newJournalEntries[0]?.id,
      delta,
    };
    writeIdempotencyAppliedAdminTx(db, tx, idemKey, 'po_receive', grn.id, extra);

    return { status: 'applied' as const, resultDocId: grn.id, extra };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return res;
}

// ============================================================================
// 9. Authoritative Supplier Invoice (3-Way Match + AP Control 2010 / GRNI 2020)
// ============================================================================
export async function executeAdminFirestoreSupplierInvoice(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const rawInv = body.invoice || body.invoiceInput;
  if (!rawInv?.locationId || !rawInv?.supplierId) {
    throw new Error('Valid SupplierInvoice or invoiceInput payload required.');
  }
  if (!userHasBranchAccess(session, rawInv.locationId)) {
    throw new Error(`BRANCH_SCOPE_DENIED: Cannot post supplier invoice for ${rawInv.locationId}.`);
  }

  // Server check for duplicate GRN invoice before starting tx
  let existingInvoicesFromDb: SupplierInvoice[] = [];
  if (rawInv.grnId) {
    const grnInvSnap = await db
      .collection('supplierInvoices')
      .where('grnId', '==', rawInv.grnId)
      .get();
    existingInvoicesFromDb = grnInvSnap.docs.map((d) => d.data() as SupplierInvoice);
    const dup = existingInvoicesFromDb.find((i) => i.status !== 'voided' && i.id !== rawInv.id);
    if (dup) {
      throw new Error(
        `DUPLICATE_GRN_INVOICE: GRN ${rawInv.grnNumber || rawInv.grnId} has already been billed on Invoice ${dup.invoiceNumber}.`
      );
    }
  }

  const idemKey = String(
    body.idempotencyKey ||
      (rawInv.grnId
        ? `sinv_grn_${rawInv.grnId}`
        : `sinv_${rawInv.id || `${rawInv.supplierId}_${Date.now()}`}`)
  );
  const coa = await resolveCoaForServerTx(db, body.snapshot?.coa);
  const baseSnapshot = buildServerSnapshot(session, coa, body.snapshot);
  const periodId = getPeriodId(rawInv.invoiceDate);
  let consumedOverrideId: string | undefined;

  const res = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const grnInvLockRef = rawInv.grnId
      ? db.collection('syncIdempotencyKeys').doc(`grn_inv_lock_${String(rawInv.grnId)}`)
      : null;
    const periodRef = db.collection('fiscalPeriods').doc(periodId);
    const poRef = rawInv.purchaseOrderId
      ? db.collection('inwardPurchaseOrders').doc(String(rawInv.purchaseOrderId))
      : null;
    const grnRef = rawInv.grnId
      ? db.collection('goodsReceivedNotes').doc(String(rawInv.grnId))
      : null;
    const supRef = db.collection('suppliers').doc(String(rawInv.supplierId));

    const [idemSnap, grnInvLockSnap, periodSnap, poSnap, grnSnap, supSnap, ovrInfo] = await Promise.all([
      tx.get(idemRef),
      grnInvLockRef ? tx.get(grnInvLockRef) : Promise.resolve(null),
      tx.get(periodRef),
      poRef ? tx.get(poRef) : Promise.resolve(null),
      grnRef ? tx.get(grnRef) : Promise.resolve(null),
      tx.get(supRef),
      verifyAndConsumeOverrideAdminTx(db, tx, session, {
        overrideToken,
        expectedAction: 'supplier_payment',
        branchId: rawInv.locationId,
        signingSecret,
      }),
    ]);

    if (idemSnap.exists) {
      const existing = idemSnap.data() || {};
      if (existing.status === 'applied' || existing.status === 'duplicate_ignored') {
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existing.resultDocId || rawInv.id || idemKey),
          extra: existing.resultPayload || {},
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate supplier invoice request.');
    }

    // Round 4 P1: Transactional lock prevents two concurrent supplier invoices for the same GRN
    if (grnInvLockSnap?.exists) {
      const lockData = grnInvLockSnap.data() || {};
      if (lockData.resultDocId && lockData.resultDocId !== rawInv.id && lockData.status === 'applied') {
        throw new RedTeamSecurityError(
          'DUPLICATE_GRN_INVOICE',
          `DUPLICATE_GRN_INVOICE: GRN ${rawInv.grnNumber || rawInv.grnId} has already been billed on Invoice ${lockData.resultDocId}.`,
          409
        );
      }
    }

    const liveSnapshot: ErpLedgerContextSnapshot = {
      ...baseSnapshot,
      fiscalPeriods: mergeLivePeriod(
        baseSnapshot.fiscalPeriods,
        periodSnap.exists ? (periodSnap.data() as FiscalPeriod) : null
      ),
    };
    // Round 4 P1: Never trust client-supplied body.po / body.grn / body.existingInvoices fallbacks!
    const livePo = poSnap?.exists ? (poSnap.data() as InwardPurchaseOrder) : undefined;
    const liveGrn = grnSnap?.exists ? (grnSnap.data() as GoodsReceivedNote) : undefined;

    const serverComputed = validateSupplierInvoiceAgainstPoGrn({
      invoice: rawInv as Record<string, any>,
      po: livePo ? (livePo as unknown as Record<string, any>) : null,
      grn: liveGrn ? (liveGrn as unknown as Record<string, any>) : null,
    });

    const invDate = String(rawInv.invoiceDate || rawInv.date || new Date().toISOString().slice(0, 10));
    const sanitizedInvInput = {
      supplierBillNumber: String(rawInv.supplierBillNumber || rawInv.invoiceNumber || ''),
      supplierId: String(rawInv.supplierId || livePo?.supplierId || liveGrn?.supplierId || ''),
      supplierName: String(rawInv.supplierName || livePo?.supplierName || liveGrn?.supplierName || 'Supplier'),
      purchaseOrderId: rawInv.purchaseOrderId || undefined,
      poNumber: rawInv.poNumber || livePo?.poNumber || undefined,
      grnId: rawInv.grnId || undefined,
      grnNumber: rawInv.grnNumber || liveGrn?.grnNumber || undefined,
      locationId: String(rawInv.locationId || ''),
      invoiceDate: invDate,
      dueDate: String(rawInv.dueDate || invDate),
      lines: Array.isArray(rawInv.lines) ? rawInv.lines : [],
      subtotal: serverComputed.subtotal,
      taxTotal: serverComputed.taxTotal,
      grandTotal: serverComputed.grandTotal,
      paidAmount: 0,
      balanceDue: serverComputed.grandTotal,
      status: 'draft' as const,
    };

    const delta = orchestrateSupplierInvoiceErpEffects(liveSnapshot, {
      invoiceInput: sanitizedInvInput,
      existingCount: Number(body.existingCount || 0),
      po: livePo,
      grn: liveGrn,
      existingInvoices: existingInvoicesFromDb,
      approveOverride: Boolean(
        body.approveOverride && (rolePermitsAction(session.role, 'supplier_payment') || ovrInfo.claims)
      ),
    });

    if (grnInvLockRef) {
      tx.set(grnInvLockRef, {
        idempotencyKey: `grn_inv_lock_${String(rawInv.grnId)}`,
        operationType: 'grn_invoice_lock',
        status: 'applied',
        resultDocId: delta.invoice.id,
        processedAt: new Date().toISOString(),
      });
    }

    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, 'supplier_payment');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    tx.set(
      db.collection('supplierInvoices').doc(delta.invoice.id),
      sanitizeFirestoreAdminData(delta.invoice)
    );

    if (delta.invoice.status === 'posted' && supSnap.exists) {
      const liveSup = supSnap.data() as Supplier;
      tx.set(
        supRef,
        sanitizeFirestoreAdminData({
          ...liveSup,
          totalPurchases: roundMoney(
            Number(liveSup.totalPurchases || 0) + Number(delta.invoice.grandTotal || 0)
          ),
          outstandingPayable: roundMoney(
            Number(liveSup.outstandingPayable || 0) + Number(delta.invoice.grandTotal || 0)
          ),
        }),
        { merge: true }
      );
    }

    writeErpDeltaToAdminTx(db, tx, delta, idemKey, ovrInfo.claims);
    const extra = {
      invoice: delta.invoice,
      journalEntryId: delta.invoice.journalEntryId,
      delta,
    };
    writeIdempotencyAppliedAdminTx(db, tx, idemKey, 'supplier_invoice', delta.invoice.id, extra);

    return { status: 'applied' as const, resultDocId: delta.invoice.id, extra };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return res;
}

// ============================================================================
// 10. Authoritative Supplier Payment + FIFO Invoice Allocation
// ============================================================================
export async function executeAdminFirestoreSupplierPayment(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const {
    paymentId,
    supplierId,
    supplierName,
    locationId,
    date,
    amount,
    paymentMethod,
    referenceNumber,
    txRecord,
    bankAccountId,
    cashTx,
    chequeRecord,
    idempotencyKey,
    snapshot,
  } = body;

  const resolvedPayId = String(paymentId || txRecord?.id || '');
  if (!resolvedPayId || !supplierId || !locationId) {
    throw new Error('Valid supplier payment payload required.');
  }
  const payAmt = validatePositiveMoneyAmount(amount, 'supplier payment amount');
  if (!userHasBranchAccess(session, locationId)) {
    throw new Error(`BRANCH_SCOPE_DENIED: Cannot process supplier payment for ${locationId}.`);
  }

  const idemKey = String(idempotencyKey || `spay_${resolvedPayId}`);
  const requestHash = computeCanonicalPayloadHash({
    op: 'supplier_payment',
    supplierId,
    locationId,
    amount: payAmt,
    paymentMethod: paymentMethod || 'bank_transfer',
  });
  const coa = await resolveCoaForServerTx(db, snapshot?.coa);
  const baseSnapshot = buildServerSnapshot(session, coa, snapshot);
  const payDate = date || new Date().toISOString();
  const periodId = getPeriodId(payDate);

  // Query open invoices for supplier
  const openInvSnap = await db
    .collection('supplierInvoices')
    .where('supplierId', '==', supplierId)
    .get();
  const openInvIds = openInvSnap.docs
    .map((d) => d.data() as SupplierInvoice)
    .filter((i) => i.status !== 'voided' && i.status !== 'paid')
    .map((i) => i.id);

  let consumedOverrideId: string | undefined;

  const res = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const periodRef = db.collection('fiscalPeriods').doc(periodId);
    const supRef = db.collection('suppliers').doc(String(supplierId));
    const bankRef = bankAccountId ? db.collection('bankAccounts').doc(String(bankAccountId)) : null;
    const invRefs = openInvIds.map((id) => db.collection('supplierInvoices').doc(id));
    const chqGuardRef = chequeRecord?.chequeNumber
      ? db.collection('syncIdempotencyKeys').doc(`chq_num_${chequeRecord.chequeNumber}`)
      : null;

    const [idemSnap, periodSnap, supSnap, bankSnap, invSnaps, chqGuardSnap, ovrInfo] =
      await Promise.all([
        tx.get(idemRef),
        tx.get(periodRef),
        tx.get(supRef),
        bankRef ? tx.get(bankRef) : Promise.resolve(null),
        Promise.all(invRefs.map((r) => tx.get(r))),
        chqGuardRef ? tx.get(chqGuardRef) : Promise.resolve(null),
        verifyAndConsumeOverrideAdminTx(db, tx, session, {
          overrideToken,
          expectedAction: 'supplier_payment',
          branchId: locationId,
          signingSecret,
          targetId: String(supplierId),
          amount: payAmt,
        }),
      ]);

    if (idemSnap.exists) {
      const existing = idemSnap.data() || {};
      const existingHash = existing.resultPayload?.__requestHash;
      if (existingHash && existingHash !== requestHash) {
        throw new RedTeamSecurityError(
          'IDEMPOTENCY_PAYLOAD_MISMATCH',
          'Idempotency key was already used with a different supplier payment payload.',
          409
        );
      }
      if (existing.status === 'applied' || existing.status === 'duplicate_ignored') {
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existing.resultDocId || resolvedPayId),
          extra: existing.resultPayload || {},
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate supplier payment request.');
    }

    if (bankRef && bankSnap?.exists) {
      const liveBankLoc = String((bankSnap.data() as any)?.locationId || '').trim();
      if (liveBankLoc && liveBankLoc !== locationId && !userHasBranchAccess(session, liveBankLoc)) {
        throw new RedTeamSecurityError(
          'BRANCH_SCOPE_DENIED',
          `Bank account "${bankAccountId}" does not belong to branch "${locationId}".`,
          403
        );
      }
    }

    if (chqGuardSnap?.exists && chqGuardSnap.data()?.resultDocId !== chequeRecord?.id) {
      throw new Error(`DUPLICATE_CHEQUE: Cheque #${chequeRecord?.chequeNumber} is already recorded.`);
    }

    const liveSup: Supplier = supSnap.exists
      ? (supSnap.data() as Supplier)
      : ({ id: supplierId, name: supplierName || 'Supplier' } as Supplier);
    const liveInvoices = invSnaps.filter((s) => s.exists).map((s) => s.data() as SupplierInvoice);

    const liveSnapshot: ErpLedgerContextSnapshot = {
      ...baseSnapshot,
      fiscalPeriods: mergeLivePeriod(
        baseSnapshot.fiscalPeriods,
        periodSnap.exists ? (periodSnap.data() as FiscalPeriod) : null
      ),
    };

    const rawAllocations = Array.isArray(body.allocations) ? body.allocations : null;
    const branchScopedInvoices = liveInvoices.filter(
      (inv) => !inv.locationId || userHasBranchAccess(session, String(inv.locationId))
    );
    const explicitAlloc =
      rawAllocations && rawAllocations.length > 0
        ? validateSupplierAllocationsAgainstLiveInvoices({
            rawAllocations,
            liveInvoices,
            supplierId: String(supplierId),
            paymentId: resolvedPayId,
            paymentAmount: payAmt,
            payDate,
            actorName: session.name || session.username,
            isBranchAllowed: (b) => userHasBranchAccess(session, b),
          })
        : null;

    const delta = orchestrateSupplierPaymentErpEffects(liveSnapshot, {
      txId: resolvedPayId,
      supplier: liveSup,
      locationId,
      date: payDate,
      amount: payAmt,
      paymentMethod: paymentMethod || 'bank_transfer',
      referenceNumber,
      existingInvoices: explicitAlloc ? [] : branchScopedInvoices,
    });

    const finalUpdatedInvoices = explicitAlloc ? explicitAlloc.updatedInvoices : delta.updatedInvoices;
    const finalAllocations = explicitAlloc ? explicitAlloc.allocations : delta.newAllocations;

    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, 'supplier_payment');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    const safeTxRecord: SupplierTransaction = {
      id: String(txRecord?.id || resolvedPayId),
      supplierId: String(supplierId),
      supplierName: liveSup.name || supplierName || 'Supplier',
      locationId,
      date: payDate,
      type: 'payment',
      amount: payAmt,
      paymentMethod: paymentMethod || 'bank_transfer',
      referenceNumber: referenceNumber || resolvedPayId,
      createdBy: session.name || session.username,
    } as unknown as SupplierTransaction;
    tx.set(
      db.collection('supplierTransactions').doc(safeTxRecord.id),
      sanitizeFirestoreAdminData(safeTxRecord)
    );

    tx.set(
      supRef,
      sanitizeFirestoreAdminData({
        ...liveSup,
        paidAmount: roundMoney(Number(liveSup.paidAmount || 0) + payAmt),
        outstandingPayable: roundMoney(Math.max(0, Number(liveSup.outstandingPayable || 0) - payAmt)),
      }),
      { merge: true }
    );

    for (const inv of finalUpdatedInvoices) {
      if (openInvIds.includes(inv.id) && inv.supplierId === supplierId) {
        tx.set(
          db.collection('supplierInvoices').doc(inv.id),
          sanitizeFirestoreAdminData(inv),
          { merge: true }
        );
      }
    }
    for (const alloc of finalAllocations) {
      tx.set(
        db.collection('paymentAllocations').doc(alloc.id),
        sanitizeFirestoreAdminData({ ...alloc, idempotencyKey: idemKey })
      );
    }
    if (bankRef && bankSnap?.exists) {
      const liveBank = bankSnap.data() as BankAccount;
      tx.set(
        bankRef,
        sanitizeFirestoreAdminData({
          ...liveBank,
          currentBalance: roundMoney(Number(liveBank.currentBalance || 0) - payAmt),
        }),
        { merge: true }
      );
    }
    if ((paymentMethod || 'bank_transfer') === 'cash') {
      const safeCashId =
        cashTx?.id && isValidFirestoreDocId(cashTx.id) ? String(cashTx.id) : `ctx_spay_${resolvedPayId}`;
      tx.set(
        db.collection('cashTransactions').doc(safeCashId),
        sanitizeFirestoreAdminData({
          id: safeCashId,
          locationId,
          type: 'cash_out',
          category: 'supplier_payment',
          amount: payAmt,
          description: `Supplier payment ${liveSup.name || supplierId}`,
          referenceId: resolvedPayId,
          paymentMode: 'cash',
          handledBy: session.name || session.username,
          performedBy: session.name || session.username,
          operatorId: session.staffId,
          date: payDate,
        })
      );
    }
    if (chequeRecord?.id && isValidFirestoreDocId(chequeRecord.id)) {
      const safeCheque = buildServerVerifiedChequeRecord({
        rawCheque: chequeRecord,
        authoritativeAmount: payAmt,
        locationId,
        partyId: String(supplierId),
        partyName: liveSup.name || supplierName || 'Supplier',
        expectedType: 'issued',
      });
      tx.set(
        db.collection('cheques').doc(safeCheque.id),
        sanitizeFirestoreAdminData(safeCheque)
      );
      if (chqGuardRef) {
        writeIdempotencyAppliedAdminTx(
          db,
          tx,
          `chq_num_${safeCheque.chequeNumber}`,
          'cheque_unique',
          safeCheque.id
        );
      }
    }

    writeErpDeltaToAdminTx(db, tx, delta, idemKey, ovrInfo.claims);
    const extra = {
      updatedInvoices: finalUpdatedInvoices,
      newAllocations: finalAllocations,
      journalEntryId: delta.newJournalEntries[0]?.id,
      delta,
      __requestHash: requestHash,
    };
    writeIdempotencyAppliedAdminTx(db, tx, idemKey, 'supplier_payment', resolvedPayId, extra);

    return { status: 'applied' as const, resultDocId: resolvedPayId, extra };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return res;
}

// ============================================================================
// 11. Authoritative Tailoring Consumption (DR 5020 WIP / CR 1200)
// ============================================================================
export async function executeAdminFirestoreTailoringConsume(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const orderObj: TailoringOrder = body.order || {
    id: body.orderId,
    orderNumber: body.orderNumber || body.orderId,
    locationId: body.branchId,
    linkedFabricId: body.fabricId,
    metersConsumed: body.metersConsumed,
    bookingDate: body.bookingDate || new Date().toISOString(),
  };
  const normCons = normalizeTailoringOrderConsumption(orderObj);
  const fabricId = body.fabricId || normCons.fabricId;
  const branchId = body.branchId || orderObj.locationId;
  const resolvedMeters = Number(body.metersConsumed ?? normCons.meters);
  if (!orderObj?.id || !fabricId || !branchId || !Number.isFinite(resolvedMeters) || resolvedMeters <= 0) {
    throw new Error('orderId, fabricId, branchId, and positive metersConsumed required.');
  }
  const canonicalOrderObj: TailoringOrder = {
    ...orderObj,
    linkedFabricId: orderObj.linkedFabricId || fabricId,
    fabricMetersConsumed: orderObj.fabricMetersConsumed ?? resolvedMeters,
  };
  if (!userHasBranchAccess(session, branchId)) {
    throw new Error(`BRANCH_SCOPE_DENIED: Cannot consume tailoring stock at branch ${branchId}.`);
  }

  const idemKey = String(body.idempotencyKey || `tlr_${orderObj.id}`);
  const coa = await resolveCoaForServerTx(db, body.snapshot?.coa);
  const baseSnapshot = buildServerSnapshot(session, coa, body.snapshot);
  const periodId = getPeriodId(orderObj.bookingDate);
  const whId = body.warehouseLocationId || getDefaultWarehouseId(branchId, 'showroom');
  const balId = makeStockBalanceId(fabricId, body.variantId || normCons.variantId || 'base', whId);
  let consumedOverrideId: string | undefined;

  const res = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const settingsRef = db.collection('storeSettings').doc('global_config');
    const periodRef = db.collection('fiscalPeriods').doc(periodId);
    const orderRef = db.collection('tailoringOrders').doc(String(orderObj.id));
    const fabRef = db.collection('fabrics').doc(fabricId);
    const balRef = db.collection('stockBalances').doc(balId);

    const [idemSnap, settingsSnap, periodSnap, orderSnap, fabSnap, balSnap, ovrInfo] = await Promise.all([
      tx.get(idemRef),
      tx.get(settingsRef),
      tx.get(periodRef),
      tx.get(orderRef),
      tx.get(fabRef),
      tx.get(balRef),
      verifyAndConsumeOverrideAdminTx(db, tx, session, {
        overrideToken,
        expectedAction: 'tailoring_consume',
        branchId,
        signingSecret,
      }),
    ]);

    if (idemSnap.exists) {
      const existing = idemSnap.data() || {};
      if (existing.status === 'applied' || existing.status === 'duplicate_ignored') {
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existing.resultDocId || orderObj.id),
          extra: existing.resultPayload || {},
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate tailoring request.');
    }

    // Round 4 P0: Enforce warehouseLocationId -> branchId ownership
    await verifyWarehouseInAdminTx(db, tx, whId, branchId);

    // Round 4 P0: Require authoritative tailoringOrders record to exist in DB
    if (!orderSnap.exists) {
      throw new RedTeamSecurityError(
        'TAILORING_ORDER_NOT_FOUND',
        `Tailoring order "${orderObj.id}" not found.`,
        404
      );
    }
    const liveOrder = orderSnap.data() as TailoringOrder;
    const liveOrderBranch = String(liveOrder.locationId || '').trim();
    if (liveOrderBranch && liveOrderBranch !== branchId) {
      throw new RedTeamSecurityError(
        'BRANCH_SCOPE_DENIED',
        `Tailoring order "${orderObj.id}" belongs to branch "${liveOrderBranch}", not "${branchId}".`,
        403
      );
    }
    if (liveOrder.materialConsumedMovementId) {
      throw new RedTeamSecurityError(
        'TAILORING_ALREADY_CONSUMED',
        `Tailoring order "${orderObj.id}" has already consumed material.`,
        409
      );
    }
    const liveNorm = normalizeTailoringOrderConsumption(liveOrder);
    if (liveNorm.fabricId && liveNorm.fabricId !== fabricId) {
      throw new RedTeamSecurityError(
        'MATERIAL_NOT_IN_ORDER',
        `Fabric "${fabricId}" does not match tailoring order's linked fabric "${liveNorm.fabricId}".`,
        400
      );
    }
    const allocatedMeters = Number(liveNorm.meters || 0);
    if (allocatedMeters > 0 && resolvedMeters > allocatedMeters + 0.0001) {
      throw new RedTeamSecurityError(
        'INVALID_QUANTITY',
        `Requested consumption (${resolvedMeters}m) exceeds allocated meters (${allocatedMeters}m) on tailoring order "${orderObj.id}".`,
        400
      );
    }

    const authoritativeOrderObj: TailoringOrder = {
      ...liveOrder,
      linkedFabricId: liveNorm.fabricId || fabricId,
      fabricMetersConsumed: resolvedMeters,
    };

    const storeAllowsNegative = parseStoreAllowsNegativeStock(
      settingsSnap.exists ? settingsSnap.data() : undefined
    );
    const allowNegative = Boolean(
      storeAllowsNegative ||
        (body.allowNegativeOverride &&
          (rolePermitsAction(session.role, 'stock_adjustment') || Boolean(ovrInfo.claims)))
    );

    const liveSnapshot: ErpLedgerContextSnapshot = {
      ...baseSnapshot,
      fiscalPeriods: mergeLivePeriod(
        baseSnapshot.fiscalPeriods,
        periodSnap.exists ? (periodSnap.data() as FiscalPeriod) : null
      ),
      fabrics: mergeLiveFabrics(
        baseSnapshot.fabrics,
        fabSnap.exists ? [fabSnap.data() as FabricItem] : []
      ),
      stockBalances: mergeLiveBalances(
        baseSnapshot.stockBalances,
        balSnap.exists ? [balSnap.data() as StockBalance] : []
      ),
    };

    const delta = orchestrateTailoringConsumptionErpEffects(liveSnapshot, authoritativeOrderObj, {
      allowNegativeStock: allowNegative,
      strictMissingBalance: true,
      allowMigrationSeed: false,
    });

    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, 'tailoring_consume');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    tx.set(orderRef, sanitizeFirestoreAdminData(delta.updatedOrder), { merge: true });

    const baseFab = liveSnapshot.fabrics.find((f) => f.id === fabricId);
    if (baseFab) {
      tx.set(
        fabRef,
        sanitizeFirestoreAdminData(applyDeltaToFabricDoc(baseFab, delta.newBalances)),
        { merge: true }
      );
    }

    writeErpDeltaToAdminTx(db, tx, delta, idemKey, ovrInfo.claims);
    const extra = {
      updatedOrder: delta.updatedOrder,
      actualMaterialCost: delta.updatedOrder.actualMaterialCost,
      journalEntryId: delta.newJournalEntries[0]?.id,
      delta,
    };
    writeIdempotencyAppliedAdminTx(db, tx, idemKey, 'tailoring_consume', orderObj.id, extra);

    return { status: 'applied' as const, resultDocId: orderObj.id, extra };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return res;
}

// ============================================================================
// 12. Authoritative Cash Expense / Petty Cash Out
// ============================================================================
export async function executeAdminFirestoreCashExpense(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const { cashTx, activeShift, bankAccountId, idempotencyKey, snapshot } = body;
  const safeCashTx = validateAndSanitizeCashTx(
    cashTx,
    session.staffId,
    session.name || session.username
  );
  if (!userHasBranchAccess(session, safeCashTx.locationId)) {
    throw new Error(`BRANCH_SCOPE_DENIED: Cannot record cash tx for branch ${safeCashTx.locationId}.`);
  }

  const idemKey = String(idempotencyKey || `cash_exp_${safeCashTx.id}`);
  const requestHash = computeCanonicalPayloadHash({
    op: 'cash_transaction',
    id: safeCashTx.id,
    locationId: safeCashTx.locationId,
    type: safeCashTx.type,
    amount: safeCashTx.amount,
  });
  const coa = await resolveCoaForServerTx(db, snapshot?.coa);
  const baseSnapshot = buildServerSnapshot(session, coa, snapshot);
  const periodId = getPeriodId(safeCashTx.date);
  let consumedOverrideId: string | undefined;

  const res = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const periodRef = db.collection('fiscalPeriods').doc(periodId);
    const resolvedShiftId = activeShift?.id
      ? String(activeShift.id).trim()
      : (safeCashTx as any).shiftId
        ? String((safeCashTx as any).shiftId).trim()
        : '';
    const shiftRef = resolvedShiftId ? db.collection('posShifts').doc(resolvedShiftId) : null;
    const bankRef = bankAccountId ? db.collection('bankAccounts').doc(String(bankAccountId)) : null;

    const [idemSnap, periodSnap, shiftSnap, bankSnap, ovrInfo] = await Promise.all([
      tx.get(idemRef),
      tx.get(periodRef),
      shiftRef ? tx.get(shiftRef) : Promise.resolve(null),
      bankRef ? tx.get(bankRef) : Promise.resolve(null),
      verifyAndConsumeOverrideAdminTx(db, tx, session, {
        overrideToken,
        expectedAction: 'cash_operation',
        branchId: safeCashTx.locationId,
        signingSecret,
        targetId: safeCashTx.id,
        amount: safeCashTx.amount,
      }),
    ]);

    if (idemSnap.exists) {
      const existing = idemSnap.data() || {};
      const existingHash = existing.resultPayload?.__requestHash;
      if (existingHash && existingHash !== requestHash) {
        throw new RedTeamSecurityError(
          'IDEMPOTENCY_PAYLOAD_MISMATCH',
          'Idempotency key was already used with a different cash transaction payload.',
          409
        );
      }
      if (existing.status === 'applied' || existing.status === 'duplicate_ignored') {
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existing.resultDocId || safeCashTx.id),
          extra: existing.resultPayload || {},
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate cash expense request.');
    }

    if (shiftRef) {
      if (!shiftSnap?.exists) {
        throw new RedTeamSecurityError('INVALID_SHIFT', `POS shift "${resolvedShiftId}" does not exist.`, 400);
      }
      const liveShift = shiftSnap.data() as PosShift;
      if (liveShift.locationId && liveShift.locationId !== safeCashTx.locationId) {
        throw new RedTeamSecurityError(
          'BRANCH_SCOPE_DENIED',
          `POS shift "${resolvedShiftId}" does not belong to branch "${safeCashTx.locationId}".`,
          403
        );
      }
      if (liveShift.status === 'closed') {
        throw new RedTeamSecurityError('SHIFT_CLOSED', `POS shift "${resolvedShiftId}" is already closed.`, 409);
      }
    }

    if (bankRef) {
      if (!bankSnap?.exists) {
        throw new RedTeamSecurityError(
          'BANK_ACCOUNT_NOT_FOUND',
          `Bank account "${bankAccountId}" does not exist.`,
          404
        );
      }
      const liveBankLoc = String((bankSnap.data() as any)?.locationId || '').trim();
      if (liveBankLoc && liveBankLoc !== safeCashTx.locationId && !userHasBranchAccess(session, liveBankLoc)) {
        throw new RedTeamSecurityError(
          'BRANCH_SCOPE_DENIED',
          `Bank account "${bankAccountId}" does not belong to branch "${safeCashTx.locationId}".`,
          403
        );
      }
    }

    // Round 4 P0: Cashier cash_out (expenses / petty cash) above limit requires manager override
    if (
      session.role === 'cashier' &&
      safeCashTx.type === 'cash_out' &&
      safeCashTx.category !== 'sale' &&
      safeCashTx.amount > CASHIER_MAX_CASH_OUT_WITHOUT_OVERRIDE &&
      !ovrInfo.claims
    ) {
      throw new RedTeamSecurityError(
        'CASHIER_CASHOUT_OVERRIDE_REQUIRED',
        `Cashier cash-out of ${safeCashTx.amount} requires a valid manager override token.`,
        403
      );
    }

    const liveSnapshot: ErpLedgerContextSnapshot = {
      ...baseSnapshot,
      fiscalPeriods: mergeLivePeriod(
        baseSnapshot.fiscalPeriods,
        periodSnap.exists ? (periodSnap.data() as FiscalPeriod) : null
      ),
    };

    const delta = orchestrateCashExpenseErpEffects(liveSnapshot, safeCashTx);

    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, 'cash_operation');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    tx.set(
      db.collection('cashTransactions').doc(safeCashTx.id),
      sanitizeFirestoreAdminData(safeCashTx)
    );

    if (shiftRef && shiftSnap?.exists && (safeCashTx as any).fromType !== 'bank') {
      const liveShift = shiftSnap.data() as PosShift;
      const amt = safeCashTx.amount;
      const deltaAmt = safeCashTx.type === 'cash_out' ? -amt : amt;
      tx.set(
        shiftRef,
        sanitizeFirestoreAdminData({
          ...liveShift,
          cashExpenses:
            safeCashTx.type === 'cash_out'
              ? roundMoney(Number(liveShift.cashExpenses || 0) + amt)
              : liveShift.cashExpenses,
          nonSaleCashIn:
            safeCashTx.type === 'cash_in'
              ? roundMoney(Number(liveShift.nonSaleCashIn || 0) + amt)
              : liveShift.nonSaleCashIn,
          expectedCashAtClose: roundMoney(Number(liveShift.expectedCashAtClose || 0) + deltaAmt),
        }),
        { merge: true }
      );
    }

    if (bankRef && bankSnap?.exists) {
      const liveBank = bankSnap.data() as BankAccount;
      const amt = safeCashTx.amount;
      const bDelta = safeCashTx.type === 'cash_out' ? -amt : amt;
      tx.set(
        bankRef,
        sanitizeFirestoreAdminData({
          ...liveBank,
          currentBalance: roundMoney(Number(liveBank.currentBalance || 0) + bDelta),
        }),
        { merge: true }
      );
    }

    writeErpDeltaToAdminTx(db, tx, delta, idemKey, ovrInfo.claims);
    const extra = {
      cashTx: safeCashTx,
      journalEntryId: delta.newJournalEntries[0]?.id,
      delta,
      __requestHash: requestHash,
    };
    writeIdempotencyAppliedAdminTx(db, tx, idemKey, 'cash_transaction', safeCashTx.id, extra);

    return { status: 'applied' as const, resultDocId: safeCashTx.id, extra };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return res;
}

// ============================================================================
// 13. Authoritative Cheque Status Transition (Cleared / Bounced)
// ============================================================================
export async function executeAdminFirestoreChequeStatus(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const { cheque, newStatus: rawNewStatus, bankAccountId, idempotencyKey, snapshot } = body;
  const chqId = String(cheque?.id || body.chequeId || '').trim();
  const allowedStatuses = new Set(['cleared', 'bounced', 'deposited', 'cancelled']);
  if (!chqId || !isValidFirestoreDocId(chqId) || typeof rawNewStatus !== 'string' || !rawNewStatus) {
    throw new Error('cheque id and valid string newStatus are required.');
  }
  if (!allowedStatuses.has(rawNewStatus)) {
    throw new RedTeamSecurityError('INVALID_CHEQUE_STATUS', `Unsupported cheque status "${rawNewStatus}".`, 400);
  }
  const newStatus = rawNewStatus as ChequeRecord['status'];

  const idemKey = String(idempotencyKey || `cheque_${chqId}_${newStatus}`);
  const requestHash = computeCanonicalPayloadHash({
    op: 'cheque_clearing',
    chequeId: chqId,
    newStatus,
  });
  const coa = await resolveCoaForServerTx(db, snapshot?.coa);
  const baseSnapshot = buildServerSnapshot(session, coa, snapshot);
  const periodId = getPeriodId();
  let consumedOverrideId: string | undefined;

  const res = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const periodRef = db.collection('fiscalPeriods').doc(periodId);
    const chqRef = db.collection('cheques').doc(chqId);
    const bankRef = bankAccountId ? db.collection('bankAccounts').doc(String(bankAccountId)) : null;

    const [idemSnap, periodSnap, chqSnap, bankSnap] = await Promise.all([
      tx.get(idemRef),
      tx.get(periodRef),
      tx.get(chqRef),
      bankRef ? tx.get(bankRef) : Promise.resolve(null),
    ]);

    if (idemSnap.exists) {
      const existing = idemSnap.data() || {};
      const existingHash = existing.resultPayload?.__requestHash;
      if (existingHash && existingHash !== requestHash) {
        throw new RedTeamSecurityError(
          'IDEMPOTENCY_PAYLOAD_MISMATCH',
          'Idempotency key was already used with a different cheque status payload.',
          409
        );
      }
      if (existing.status === 'applied' || existing.status === 'duplicate_ignored') {
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existing.resultDocId || chqId),
          extra: existing.resultPayload || {},
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate cheque update request.');
    }

    if (!chqSnap.exists) {
      throw new RedTeamSecurityError(
        'CHEQUE_NOT_FOUND',
        `Cheque "${chqId}" does not exist in authoritative database.`,
        404
      );
    }
    const liveChq = chqSnap.data() as ChequeRecord;
    if (!userHasBranchAccess(session, liveChq.locationId)) {
      throw new RedTeamSecurityError(
        'BRANCH_SCOPE_DENIED',
        `Cannot update cheque "${chqId}" belonging to branch "${liveChq.locationId}".`,
        403
      );
    }
    const currentChqStatus = String(liveChq.status || 'pending');
    if (currentChqStatus === 'cleared' || currentChqStatus === 'bounced' || currentChqStatus === 'cancelled') {
      throw new Error(
        `ALREADY_FINALIZED: Cheque #${liveChq.chequeNumber} is already finalized as "${currentChqStatus}".`
      );
    }
    const allowedNextChq: Record<string, Set<string>> = {
      pending: new Set(['deposited', 'cleared', 'bounced', 'cancelled']),
      deposited: new Set(['cleared', 'bounced']),
    };
    const permittedChqSet = allowedNextChq[currentChqStatus];
    if (!permittedChqSet || !permittedChqSet.has(newStatus)) {
      throw new RedTeamSecurityError(
        'INVALID_CHEQUE_TRANSITION',
        `Cannot transition cheque #${liveChq.chequeNumber} from "${currentChqStatus}" to "${newStatus}".`,
        409
      );
    }

    const ovrInfo = await verifyAndConsumeOverrideAdminTx(db, tx, session, {
      overrideToken,
      expectedAction: 'cash_operation',
      branchId: liveChq.locationId,
      signingSecret,
      targetId: liveChq.id,
      amount: Number(liveChq.amount || 0),
    });

    if (bankRef) {
      if (!bankSnap?.exists) {
        throw new RedTeamSecurityError(
          'BANK_ACCOUNT_NOT_FOUND',
          `Bank account "${bankAccountId}" does not exist.`,
          404
        );
      }
      const liveBankLoc = String((bankSnap.data() as any)?.locationId || '').trim();
      if (liveBankLoc && liveBankLoc !== liveChq.locationId && !userHasBranchAccess(session, liveBankLoc)) {
        throw new RedTeamSecurityError(
          'BRANCH_SCOPE_DENIED',
          `Bank account "${bankAccountId}" does not belong to branch "${liveChq.locationId}".`,
          403
        );
      }
    }

    const partyCustRef =
      newStatus === 'bounced' && liveChq.type === 'received' && liveChq.partyId
        ? db.collection('customers').doc(String(liveChq.partyId))
        : null;
    const partyCreditAccRef =
      newStatus === 'bounced' && liveChq.type === 'received' && liveChq.partyId
        ? db.collection('customerCreditAccounts').doc(String(liveChq.partyId))
        : null;
    const partySupRef =
      newStatus === 'bounced' && liveChq.type === 'issued' && liveChq.partyId
        ? db.collection('suppliers').doc(String(liveChq.partyId))
        : null;

    const [custSnap, accSnap, supSnap] = await Promise.all([
      partyCustRef ? tx.get(partyCustRef) : Promise.resolve(null),
      partyCreditAccRef ? tx.get(partyCreditAccRef) : Promise.resolve(null),
      partySupRef ? tx.get(partySupRef) : Promise.resolve(null),
    ]);

    const liveSnapshot: ErpLedgerContextSnapshot = {
      ...baseSnapshot,
      fiscalPeriods: mergeLivePeriod(
        baseSnapshot.fiscalPeriods,
        periodSnap.exists ? (periodSnap.data() as FiscalPeriod) : null
      ),
    };

    const delta = orchestrateChequeStatusErpEffects(liveSnapshot, liveChq, newStatus);
    const nextCheque = {
      ...liveChq,
      status: newStatus,
      updatedAt: new Date().toISOString(),
    };

    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, 'cash_operation');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    tx.set(chqRef, sanitizeFirestoreAdminData(nextCheque), { merge: true });

    const amt = roundMoney(Number(liveChq.amount || 0));
    if (newStatus === 'cleared' && bankRef && bankSnap?.exists && amt > 0) {
      const liveBank = bankSnap.data() as BankAccount;
      const bDelta = liveChq.type === 'received' ? amt : -amt;
      tx.set(
        bankRef,
        sanitizeFirestoreAdminData({
          ...liveBank,
          currentBalance: roundMoney(Number(liveBank.currentBalance || 0) + bDelta),
        }),
        { merge: true }
      );
    }

    if (newStatus === 'bounced' && amt > 0) {
      if (partyCustRef && custSnap?.exists) {
        const liveCust = custSnap.data() as Customer;
        tx.set(
          partyCustRef,
          sanitizeFirestoreAdminData({
            ...liveCust,
            outstandingBalance: roundMoney(Number(liveCust.outstandingBalance || 0) + amt),
          }),
          { merge: true }
        );
      }
      if (partyCreditAccRef && accSnap?.exists) {
        const liveAcc = accSnap.data() as CustomerCreditAccount;
        tx.set(
          partyCreditAccRef,
          sanitizeFirestoreAdminData({
            ...liveAcc,
            outstandingBalance: roundMoney(Number(liveAcc.outstandingBalance || 0) + amt),
          }),
          { merge: true }
        );
      }
      if (partySupRef && supSnap?.exists) {
        const liveSup = supSnap.data() as Supplier;
        tx.set(
          partySupRef,
          sanitizeFirestoreAdminData({
            ...liveSup,
            outstandingPayable: roundMoney(Number(liveSup.outstandingPayable || 0) + amt),
          }),
          { merge: true }
        );
      }
    }

    writeErpDeltaToAdminTx(db, tx, delta, idemKey, ovrInfo.claims);
    const extra = {
      updatedCheque: nextCheque,
      journalEntryId: delta.newJournalEntries[0]?.id,
      status: newStatus,
      delta,
      __requestHash: requestHash,
    };
    writeIdempotencyAppliedAdminTx(db, tx, idemKey, 'cheque_clearing', liveChq.id, extra);

    return { status: 'applied' as const, resultDocId: liveChq.id, extra };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return res;
}

// ============================================================================
// 14. Authoritative Manual Journal Entry
// ============================================================================
export async function executeAdminFirestoreManualJournal(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const entryInput: CreatePostedJournalInput = body.entry;
  if (!entryInput?.locationId || !Array.isArray(entryInput?.lines)) {
    throw new Error('Valid balanced journal entry with locationId and lines[] required.');
  }
  if (!userHasBranchAccess(session, entryInput.locationId)) {
    throw new Error(`BRANCH_SCOPE_DENIED: Cannot post journal for ${entryInput.locationId}.`);
  }
  // Round 4 P2 + SEC V10: Validate branch access AND strict header-branch match on every manual journal line
  const headerBranch = String(entryInput.locationId).trim();
  for (let lineIdx = 0; lineIdx < entryInput.lines.length; lineIdx += 1) {
    const line = entryInput.lines[lineIdx] as any;
    if (line && Object.prototype.hasOwnProperty.call(line, 'locationId') && line.locationId !== undefined) {
      if (typeof line.locationId !== 'string' || !line.locationId.trim()) {
        throw new RedTeamSecurityError(
          'JOURNAL_BRANCH_DENIED',
          `Manual journal line #${lineIdx + 1} has missing, null, or blank locationId.`,
          400
        );
      }
    }
    const lineLoc =
      line?.locationId !== undefined ? String(line.locationId).trim() : headerBranch;
    if (!userHasBranchAccess(session, lineLoc)) {
      throw new RedTeamSecurityError(
        'JOURNAL_BRANCH_DENIED',
        `Operator lacks access to branch "${lineLoc}" on manual journal line #${lineIdx + 1}.`,
        403
      );
    }
    if (lineLoc !== headerBranch) {
      throw new RedTeamSecurityError(
        'MIXED_BRANCH_JOURNAL_DENIED',
        `Manual journal line #${lineIdx + 1} branch "${lineLoc}" does not match entry header branch "${headerBranch}".`,
        403
      );
    }
  }

  const idemKey = String(
    body.idempotencyKey || entryInput.idempotencyKey || `man_je_${Date.now()}`
  );
  const coa = await resolveCoaForServerTx(db, body.snapshot?.coa);
  const baseSnapshot = buildServerSnapshot(session, coa, body.snapshot);
  const periodId = getPeriodId(entryInput.postingDate);
  let consumedOverrideId: string | undefined;

  const res = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const periodRef = db.collection('fiscalPeriods').doc(periodId);
    const [idemSnap, periodSnap, ovrInfo] = await Promise.all([
      tx.get(idemRef),
      tx.get(periodRef),
      verifyAndConsumeOverrideAdminTx(db, tx, session, {
        overrideToken,
        expectedAction: 'journal_post',
        branchId: entryInput.locationId,
        signingSecret,
      }),
    ]);

    if (idemSnap.exists) {
      const existing = idemSnap.data() || {};
      if (existing.status === 'applied' || existing.status === 'duplicate_ignored') {
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existing.resultDocId || idemKey),
          extra: existing.resultPayload || {},
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate journal entry request.');
    }

    const liveSnapshot: ErpLedgerContextSnapshot = {
      ...baseSnapshot,
      fiscalPeriods: mergeLivePeriod(
        baseSnapshot.fiscalPeriods,
        periodSnap.exists ? (periodSnap.data() as FiscalPeriod) : null
      ),
    };

    const posted = postGlBundleOrThrow(liveSnapshot, {
      postingDate: entryInput.postingDate,
      locationId: headerBranch,
      sourceModule: 'manual_journal',
      sourceDocumentId: entryInput.sourceDocumentId,
      sourceReference: entryInput.sourceReference,
      description: entryInput.description,
      lines: entryInput.lines,
      createdBy: session.name || session.username,
      idempotencyKey: idemKey,
    });

    if (!posted.entry) {
      throw new Error('Journal entry already posted for this idempotency key.');
    }

    const audit = buildImmutableAuditEvent({
      actorId: session.staffId,
      actorName: session.name || session.username,
      actorRole: session.role,
      branchId: entryInput.locationId,
      action: 'JOURNAL_ENTRY_POSTED',
      targetEntity: 'journalEntries',
      targetId: posted.entry.id,
      newValue: {
        entryNumber: posted.entry.entryNumber,
        totalDebit: posted.entry.totalDebit,
      },
      referenceTxId: posted.entry.entryNumber,
    });

    const delta: ErpMutationDelta = {
      newBalances: [],
      newMovements: [],
      newCostSnapshots: [],
      newJournalEntries: [posted.entry],
      newJournalLines: posted.lines,
      newAuditEvents: [audit],
    };

    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, 'journal_post');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    writeErpDeltaToAdminTx(db, tx, delta, idemKey, ovrInfo.claims);
    const extra = {
      entry: posted.entry,
      lines: posted.lines,
      journalEntryId: posted.entry.id,
      delta,
    };
    writeIdempotencyAppliedAdminTx(db, tx, idemKey, 'manual_journal', posted.entry.id, extra);

    return { status: 'applied' as const, resultDocId: posted.entry.id, extra };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return res;
}

// ============================================================================
// 15. Authoritative Fiscal Period Close
// ============================================================================
export async function executeAdminFirestorePeriodClose(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  signingSecret: string;
  body: Record<string, any>;
  overrideToken?: string;
}): Promise<AdminErpTxResult> {
  const { db, session, signingSecret, body, overrideToken } = params;
  const { fiscalPeriod, locationId, idempotencyKey } = body;
  if (!fiscalPeriod?.id || !isValidFirestoreDocId(fiscalPeriod.id) || !locationId) {
    throw new Error('fiscalPeriod and locationId required.');
  }
  if (!userHasBranchAccess(session, locationId)) {
    throw new Error(`BRANCH_SCOPE_DENIED: Cannot close fiscal period for ${locationId}.`);
  }

  const idemKey = String(idempotencyKey || `close_${fiscalPeriod.id}`);
  const [coa, entrySnap, lineSnap] = await Promise.all([
    resolveCoaForServerTx(db),
    db.collection('journalEntries').get(),
    db.collection('journalLines').get(),
  ]);
  const liveEntries = entrySnap.docs.map((d) => d.data() as JournalEntry);
  const liveLines = lineSnap.docs.map((d) => d.data() as JournalLine);
  let consumedOverrideId: string | undefined;

  const res = await db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const periodRef = db.collection('fiscalPeriods').doc(fiscalPeriod.id);
    const [idemSnap, periodSnap, ovrInfo] = await Promise.all([
      tx.get(idemRef),
      tx.get(periodRef),
      verifyAndConsumeOverrideAdminTx(db, tx, session, {
        overrideToken,
        expectedAction: 'period_close',
        branchId: locationId,
        signingSecret,
      }),
    ]);

    if (idemSnap.exists) {
      const existing = idemSnap.data() || {};
      if (existing.status === 'applied' || existing.status === 'duplicate_ignored') {
        return {
          status: 'duplicate_ignored' as const,
          resultDocId: String(existing.resultDocId || fiscalPeriod.id),
          extra: existing.resultPayload || {},
        };
      }
      throw new Error('IDEMPOTENCY_IN_FLIGHT: Concurrent duplicate period close request.');
    }

    const livePeriod = periodSnap.exists
      ? (periodSnap.data() as FiscalPeriod)
      : (fiscalPeriod as FiscalPeriod);
    if (livePeriod.status === 'closed') {
      throw new Error(`ALREADY_CLOSED: Fiscal period "${livePeriod.name}" is already closed.`);
    }

    const closedBy = session.name || session.username;
    const closeDraft = buildPeriodClosingJournalInput({
      coa,
      entries: liveEntries,
      lines: liveLines,
      fiscalPeriod: livePeriod,
      locationId,
      closedBy,
    });

    let closingEntry: JournalEntry | undefined;
    let closingLines: JournalLine[] = [];
    if (closeDraft.journalInput) {
      const posted = postGlBundleOrThrow(
        {
          coa,
          fiscalPeriods: [livePeriod],
          journalEntries: liveEntries,
          stockBalances: [],
          stockMovements: [],
          fabrics: [],
          actorId: session.staffId,
          actorName: closedBy,
          actorRole: session.role,
        },
        closeDraft.journalInput
      );
      closingEntry = posted.entry;
      closingLines = posted.lines;
    }

    const closedPeriod: FiscalPeriod = {
      ...livePeriod,
      status: 'closed',
      closedAt: new Date().toISOString(),
      closedBy,
      ...(closingEntry ? { closingJournalEntryId: closingEntry.id } : {}),
    };

    const audit = buildImmutableAuditEvent({
      actorId: session.staffId,
      actorName: closedBy,
      actorRole: session.role,
      branchId: locationId,
      action: 'FISCAL_PERIOD_CLOSED',
      targetEntity: 'fiscalPeriods',
      targetId: livePeriod.id,
      newValue: {
        code: livePeriod.code,
        netProfitClosed: closeDraft.netProfitClosed,
        closingJournalEntryId: closingEntry?.id,
      },
      referenceTxId: livePeriod.code,
    });

    const delta: ErpMutationDelta = {
      newBalances: [],
      newMovements: [],
      newCostSnapshots: [],
      newJournalEntries: closingEntry ? [closingEntry] : [],
      newJournalLines: closingLines,
      newAuditEvents: [audit],
    };

    if (ovrInfo.claims) {
      commitConsumedOverrideInTx(tx, ovrInfo, 'period_close');
      consumedOverrideId = ovrInfo.claims.overrideId;
    }

    tx.set(periodRef, sanitizeFirestoreAdminData(closedPeriod), { merge: true });
    writeErpDeltaToAdminTx(db, tx, delta, idemKey, ovrInfo.claims);

    const extra = {
      closedPeriod,
      closingEntry,
      closingLines,
      closingJournalEntryId: closingEntry?.id,
      netProfitClosed: closeDraft.netProfitClosed,
      delta,
    };
    writeIdempotencyAppliedAdminTx(db, tx, idemKey, 'period_close', livePeriod.id, extra);

    return { status: 'applied' as const, resultDocId: livePeriod.id, extra };
  });

  if (consumedOverrideId) {
    markOverrideConsumedInMemory(consumedOverrideId);
  }
  return res;
}

// ============================================================================
// 16. Authoritative Immutable Audit Event
// ============================================================================
export async function executeAdminFirestoreAuditEvent(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  auditEvent: AuditEvent;
}): Promise<{ status: 'applied' | 'duplicate_ignored'; auditEvent: AuditEvent }> {
  const { db, session, auditEvent } = params;
  if (!auditEvent?.id || !isValidFirestoreDocId(auditEvent.id)) {
    throw new Error('Valid auditEvent with id is required.');
  }
  const idemKey = `aud_${auditEvent.id}`;
  // Server ALWAYS generates timestamp, actor identity, role, and branch scope.
  // Never trust client-supplied approvedById/approvedByName/timestamp/actorId/actorRole.
  const built = buildImmutableAuditEvent({
    actorId: session.staffId,
    actorName: session.name || session.username,
    actorRole: session.role,
    branchId: session.assignedLocationId || (session.role === 'super_admin' ? 'all' : 'unassigned'),
    action: String(auditEvent.action || 'CLIENT_AUDIT_EVENT').slice(0, 100),
    targetEntity: String(auditEvent.targetEntity || 'general').slice(0, 80),
    targetId: String(auditEvent.targetId || auditEvent.id).slice(0, 128),
    previousValue: auditEvent.previousValue,
    newValue: auditEvent.newValue,
    reason: typeof auditEvent.reason === 'string' ? auditEvent.reason.slice(0, 500) : undefined,
    referenceTxId:
      typeof auditEvent.referenceTxId === 'string' ? auditEvent.referenceTxId.slice(0, 128) : undefined,
  });
  const serverStamped: AuditEvent = {
    ...built,
    id: String(auditEvent.id),
    immutable: true,
    idempotencyKey: idemKey,
  };

  return db.runTransaction(async (tx) => {
    const idemRef = db.collection('syncIdempotencyKeys').doc(idemKey);
    const audRef = db.collection('auditEvents').doc(serverStamped.id);
    const [idemSnap, existingSnap] = await Promise.all([tx.get(idemRef), tx.get(audRef)]);
    if (existingSnap.exists) {
      throw new Error('IMMUTABLE_AUDIT_LOG: Existing audit event cannot be modified or overwritten.');
    }
    if (idemSnap.exists && idemSnap.data()?.status === 'applied') {
      return { status: 'duplicate_ignored' as const, auditEvent: serverStamped };
    }
    tx.set(audRef, sanitizeFirestoreAdminData(serverStamped));
    writeIdempotencyAppliedAdminTx(db, tx, idemKey, 'audit_event', serverStamped.id);
    return { status: 'applied' as const, auditEvent: serverStamped };
  });
}

// ============================================================================
// 17. Server-Side 12-Invariant Firestore Integrity Check
// ============================================================================
export async function runAdminFirestoreIntegrityCheck(db: FirestoreAdminLike) {
  const [
    coaSnap,
    fpSnap,
    jeSnap,
    jlSnap,
    sbSnap,
    smSnap,
    fabSnap,
    custSnap,
    accSnap,
    supSnap,
    sinvSnap,
    pallocSnap,
    salesSnap,
    retSnap,
    stnSnap,
    grnSnap,
    idemSnap,
    settingsSnap,
  ] = await Promise.all([
    db.collection('chartOfAccounts').get(),
    db.collection('fiscalPeriods').get(),
    db.collection('journalEntries').get(),
    db.collection('journalLines').get(),
    db.collection('stockBalances').get(),
    db.collection('stockMovements').get(),
    db.collection('fabrics').get(),
    db.collection('customers').get(),
    db.collection('customerCreditAccounts').get(),
    db.collection('suppliers').get(),
    db.collection('supplierInvoices').get(),
    db.collection('paymentAllocations').get(),
    db.collection('sales').get(),
    db.collection('returns').get(),
    db.collection('stockTransferNotes').get(),
    db.collection('goodsReceivedNotes').get(),
    db.collection('syncIdempotencyKeys').get(),
    db.collection('storeSettings').doc('global_config').get(),
  ]);

  const coa = coaSnap.empty
    ? buildDefaultChartOfAccounts()
    : (coaSnap.docs.map((d) => d.data()) as any);
  return runErpIntegrityCheck({
    chartOfAccounts: coa,
    fiscalPeriods: fpSnap.docs.map((d) => d.data()) as any,
    journalEntries: jeSnap.docs.map((d) => d.data()) as any,
    journalLines: jlSnap.docs.map((d) => d.data()) as any,
    stockBalances: sbSnap.docs.map((d) => d.data()) as any,
    stockMovements: smSnap.docs.map((d) => d.data()) as any,
    fabrics: fabSnap.docs.map((d) => d.data()) as any,
    customers: custSnap.docs.map((d) => d.data()) as any,
    creditAccounts: accSnap.docs.map((d) => d.data()) as any,
    suppliers: supSnap.docs.map((d) => d.data()) as any,
    supplierInvoices: sinvSnap.docs.map((d) => d.data()) as any,
    paymentAllocations: pallocSnap.docs.map((d) => d.data()) as any,
    sales: salesSnap.docs.map((d) => d.data()) as any,
    returns: retSnap.docs.map((d) => d.data()) as any,
    stockTransferNotes: stnSnap.docs.map((d) => d.data()) as any,
    goodsReceivedNotes: grnSnap.docs.map((d) => d.data()) as any,
    syncIdempotencyKeys: idemSnap.docs.map((d) => d.data()) as any,
    storeAllowsNegativeStock: parseStoreAllowsNegativeStock(
      settingsSnap.exists ? settingsSnap.data() : undefined
    ),
  });
}

// ============================================================================
// 18. Authenticated Non-GL Operational Mutations on Locked ERP Collections
// ============================================================================
export interface OperationalMutationItem {
  op: 'set' | 'delete';
  collection: string;
  docId: string;
  data?: Record<string, any>;
  merge?: boolean;
}

const ALLOWED_OPERATIONAL_COLLECTIONS = new Set([
  'cheques',
  'customerCreditAccounts',
  'customerCreditTxs',
  'cashTransactions',
  'supplierTransactions',
  'supplierPaymentReminders',
  'vendorReturns',
  'rfqs',
  'supplierQuotations',
  'storefrontOrders',
  'inwardPurchaseOrders',
  'goodsReceivedNotes',
  'stockTransferNotes',
  'stockTransfers',
  'returnVouchers',
  'interBranchSettlements',
  'returns',
  'sales',
  'fiscalPeriods',
  'chartOfAccounts',
  'customers',
  'suppliers',
  'staffUsers',
  'posShifts',
  'dayClosingReports',
  'fabricRemnants',
  'handExchanges',
  'tailoringOrders',
  'bankAccounts',
  'systemAlerts',
  'floatDiscrepancyAlerts',
  'branchChats',
  'fabrics',
  'pricingRules',
  'whatsAppNotifications',
  'whatsAppCampaigns',
  'whatsAppCrmRules',
]);

const MANAGER_OR_ADMIN_ROLES = new Set(['super_admin', 'branch_admin', 'store_manager']);

const PROTECTED_STAFF_SECURITY_FIELDS = new Set([
  'role',
  'assignedLocationId',
  'customPermissions',
  'active',
  'sessionVersion',
  'password',
  'pin',
  'passwordHash',
  'pinHash',
  'credentialSalt',
  'permissions',
  'isSuperAdmin',
  'isAdmin',
]);

const AUTHORITATIVE_FINANCIAL_COLLECTIONS = new Set([
  'sales',
  'returns',
  'returnVouchers',
  'cashTransactions',
  'customerCreditTxs',
  'interBranchSettlements',
  'supplierTransactions',
  'goodsReceivedNotes',
  'inwardPurchaseOrders',
  'purchaseOrders',
  'dayClosingReports',
  'handExchanges',
  'fabricRemnants',
  'bankAccounts',
  'stockTransferNotes',
  'stockTransfers',
  'cheques',
]);

const PROTECTED_FABRIC_FIELDS = new Set([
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
  'barcode',
  'priceOptions',
  'variants',
  'locationId',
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
]);

const PROTECTED_CUSTOMER_FIN_FIELDS = new Set([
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

const PROTECTED_SUPPLIER_FIN_FIELDS = new Set([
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

const PROTECTED_CREDIT_ACCOUNT_FIELDS = new Set([
  'outstandingBalance',
  'totalCreditSales',
  'totalPaymentsReceived',
  'creditLimit',
  'lastPaymentDate',
  'lastPaymentAmount',
  'lastSaleDate',
  'creditBalance',
]);

const PROTECTED_TAILORING_FIN_FIELDS = new Set([
  'totalAmount',
  'advancePaid',
  'balanceDue',
  'stitchingCharge',
  'materialCharge',
  'actualMaterialCost',
  'materialUnitCostAtConsumption',
  'paymentStatus',
  'linkedFabricId',
  'fabricMetersConsumed',
  'metersConsumed',
  'materialConsumedMovementId',
  'materialConsumedAt',
]);

const IMMUTABLE_LEDGER_COLLECTIONS = new Set([
  'sales',
  'returns',
  'returnVouchers',
  'customerCreditTxs',
  'interBranchSettlements',
]);

const PROTECTED_SALE_FIELDS = new Set([
  'status',
  'isVoided',
  'voidedAt',
  'grandTotal',
  'subtotal',
  'taxTotal',
  'discountTotal',
  'payments',
  'items',
  'customerId',
  'locationId',
  'costOfGoodsSold',
  'cogsTotal',
  'journalEntryId',
  'invoiceNumber',
  'balanceGiven',
  'returnStatus',
  'saleChannel',
]);

const PROTECTED_RETURN_FIELDS = new Set([
  'saleChannel',
  'totalRefundValue',
  'taxReversedTotal',
  'returnedItems',
  'originalSaleId',
  'originalInvoiceNumber',
  'locationId',
  'settlementMethod',
  'type',
  'customerId',
  'date',
  'restockedCostTotal',
]);

const PROTECTED_TRANSFER_IMMUTABLE_FIELDS = new Set([
  'status',
  'items',
  'fromLocationId',
  'toLocationId',
  'sourceLocationId',
  'destinationLocationId',
  'inTransitDispatched',
  'inTransitDispatchedAt',
  'inTransitTotalCost',
  'receiptConfirmedAt',
  'destinationManagerConfirmed',
]);

const PROTECTED_GRN_IMMUTABLE_FIELDS = new Set([
  'status',
  'items',
  'totalCost',
  'totalShortageMeters',
  'supplierId',
  'purchaseOrderId',
  'locationId',
  'journalEntryId',
  'grnNumber',
]);

const PROTECTED_TX_AMOUNT_FIELDS = new Set([
  'amount',
  'type',
  'locationId',
  'customerId',
  'supplierId',
  'referenceId',
  'referenceNumber',
  'journalEntryId',
  'balanceAfter',
]);

function assertOperationalPermission(
  session: ErpSessionUser,
  item: OperationalMutationItem
): void {
  if (!ALLOWED_OPERATIONAL_COLLECTIONS.has(item.collection)) {
    throw new Error(
      `FORBIDDEN_COLLECTION: Direct operational mutation on "${item.collection}" is blocked.`
    );
  }
  if (!isValidFirestoreDocId(item.docId)) {
    throw new Error(`Invalid docId "${item.docId}" for collection "${item.collection}".`);
  }
  const branchFields = [
    item.data?.locationId,
    item.data?.fromLocationId,
    item.data?.toLocationId,
    item.data?.branchId,
    item.data?.originLocationId,
    item.data?.returningLocationId,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  for (const bId of branchFields) {
    if (!userHasBranchAccess(session, bId)) {
      throw new Error(
        `BRANCH_SCOPE_DENIED: User cannot mutate "${item.collection}/${item.docId}" for branch "${bId}".`
      );
    }
  }

  // SECURITY HARDENING: `staffUsers` identity/RBAC/branch/permission fields can NEVER be mutated
  // through the generic operational/commit endpoint — only self `lastLogin` is allowed here.
  if (item.collection === 'staffUsers') {
    const keys = Object.keys(item.data || {});
    const isSelfLoginOnly =
      item.op === 'set' &&
      item.docId === session.staffId &&
      keys.length > 0 &&
      keys.every((k) => k === 'id' || k === 'lastLogin');
    if (isSelfLoginOnly) {
      return;
    }
    const touchesProtected = keys.some((k) => PROTECTED_STAFF_SECURITY_FIELDS.has(k));
    if (touchesProtected) {
      throw new Error(
        'RBAC_FORBIDDEN: Security-sensitive staffUsers fields (role, assignedLocationId, customPermissions, active, sessionVersion, credentials) cannot be modified via /api/erp/operational/commit. Use the dedicated Super Admin endpoint /api/auth/staff-upsert.'
      );
    }
    if (session.role !== 'super_admin') {
      throw new Error(
        'RBAC_FORBIDDEN: Only Super Admin may create, modify, or delete staffUsers records via /api/auth/staff-upsert.'
      );
    }
    return;
  }

  if (item.collection === 'fiscalPeriods' || item.collection === 'chartOfAccounts') {
    if (session.role !== 'super_admin' && session.role !== 'accountant') {
      throw new Error(`RBAC_FORBIDDEN: Role "${session.role}" cannot mutate "${item.collection}".`);
    }
    return;
  }

  if (item.collection === 'pricingRules') {
    if (!MANAGER_OR_ADMIN_ROLES.has(session.role) && session.role !== 'accountant') {
      throw new Error(`RBAC_FORBIDDEN: Role "${session.role}" cannot mutate pricingRules.`);
    }
    return;
  }

  if (item.collection === 'warehouseLocations') {
    if (session.role !== 'super_admin' && session.role !== 'branch_admin') {
      throw new Error(`RBAC_FORBIDDEN: Role "${session.role}" cannot mutate warehouseLocations.`);
    }
    return;
  }

  // Round 4 P0: Prevent non-manager/non-admin/non-accountant from mutating ANY authoritative financial collection directly
  if (AUTHORITATIVE_FINANCIAL_COLLECTIONS.has(item.collection)) {
    if (!MANAGER_OR_ADMIN_ROLES.has(session.role) && session.role !== 'accountant') {
      throw new Error(
        `RBAC_FORBIDDEN: Direct mutation of "${item.collection}" requires Manager/Admin/Accountant role.`
      );
    }
  }

  // Round 6 P0: Lock fabrics stock, pricing, tax, promo, variant & supplier fields via generic commit for ALL roles
  if (item.collection === 'fabrics' && item.op === 'set') {
    const touchedProtected = Object.keys(item.data || {}).find((k) =>
      PROTECTED_FABRIC_FIELDS.has(k)
    );
    if (touchedProtected) {
      throw new Error(
        `MUTATION_VIA_ATOMIC_ERP_ONLY: Authoritative fabric field "${touchedProtected}" cannot be mutated via /api/erp/operational/commit for any role.`
      );
    }
  }

  // Round 6 P0: Lock customer financial fields via generic commit for ALL roles
  if (item.collection === 'customers' && item.op === 'set') {
    const touchedProtected = Object.keys(item.data || {}).find((k) =>
      PROTECTED_CUSTOMER_FIN_FIELDS.has(k)
    );
    if (touchedProtected) {
      throw new Error(
        `MUTATION_VIA_ATOMIC_ERP_ONLY: Authoritative customer financial field "${touchedProtected}" cannot be mutated via /api/erp/operational/commit for any role.`
      );
    }
  }

  // Round 5 P1: Restrict posShifts financial/status/identity tampering via generic commit
  if (item.collection === 'posShifts') {
    const protectedShiftFields = [
      'openingFloat',
      'expectedCash',
      'closingCash',
      'closingCashCounted',
      'closingVariance',
      'cashExpenses',
      'totalSales',
      'totalCashSales',
      'cashierId',
      'locationId',
      'closedAt',
      'endTime',
      'status',
    ];
    const touchesProtectedShift = Object.keys(item.data || {}).some((k) =>
      protectedShiftFields.includes(k)
    );
    if (
      (item.op === 'delete' || touchesProtectedShift) &&
      !MANAGER_OR_ADMIN_ROLES.has(session.role) &&
      session.role !== 'accountant'
    ) {
      throw new Error(
        `RBAC_FORBIDDEN: Role "${session.role}" cannot mutate protected posShifts financial or status fields via operational/commit.`
      );
    }
  }

  if (item.collection === 'suppliers') {
    if (
      !MANAGER_OR_ADMIN_ROLES.has(session.role) &&
      session.role !== 'inventory_manager' &&
      session.role !== 'accountant'
    ) {
      throw new Error(
        `RBAC_FORBIDDEN: Role "${session.role}" cannot modify suppliers.`
      );
    }
    if (item.op === 'set') {
      const touchedProtected = Object.keys(item.data || {}).find((k) =>
        PROTECTED_SUPPLIER_FIN_FIELDS.has(k)
      );
      if (touchedProtected) {
        throw new Error(
          `MUTATION_VIA_ATOMIC_ERP_ONLY: Authoritative supplier financial field "${touchedProtected}" cannot be mutated via /api/erp/operational/commit for any role.`
        );
      }
    }
  }

  if (item.collection === 'customerCreditAccounts') {
    if (!MANAGER_OR_ADMIN_ROLES.has(session.role) && session.role !== 'accountant') {
      throw new Error(`RBAC_FORBIDDEN: Role "${session.role}" cannot mutate customerCreditAccounts directly.`);
    }
    if (item.op === 'delete') {
      throw new Error(
        'MUTATION_VIA_ATOMIC_ERP_ONLY: Authoritative customerCreditAccounts cannot be deleted via /api/erp/operational/commit.'
      );
    }
    if (item.op === 'set') {
      const touchedProtected = Object.keys(item.data || {}).find((k) =>
        PROTECTED_CREDIT_ACCOUNT_FIELDS.has(k)
      );
      if (touchedProtected) {
        const isZeroInit =
          !item.merge &&
          Number(item.data?.outstandingBalance || 0) === 0 &&
          Number(item.data?.totalCreditSales || 0) === 0 &&
          Number(item.data?.totalPaymentsReceived || 0) === 0 &&
          (item.data?.creditLimit === undefined ||
            Number(item.data.creditLimit) === 0 ||
            rolePermitsAction(session.role, 'credit_limit_change'));
        if (!isZeroInit) {
          throw new Error(
            `MUTATION_VIA_ATOMIC_ERP_ONLY: Authoritative credit account field "${touchedProtected}" cannot be overwritten via /api/erp/operational/commit.`
          );
        }
      }
    }
  }

  if (item.op === 'delete' && IMMUTABLE_LEDGER_COLLECTIONS.has(item.collection)) {
    throw new Error(
      `MUTATION_VIA_ATOMIC_ERP_ONLY: Authoritative ledger record "${item.collection}/${item.docId}" cannot be deleted via /api/erp/operational/commit.`
    );
  }
}

export async function executeFirestoreOperationalBatch(params: {
  db: FirestoreAdminLike;
  session: ErpSessionUser;
  operations: OperationalMutationItem[];
  auditNote?: string;
}): Promise<{ appliedCount: number }> {
  const { db, session, operations, auditNote } = params;
  if (!Array.isArray(operations) || operations.length === 0) {
    throw new Error('Non-empty operations[] array is required.');
  }
  if (operations.length > 200) {
    throw new Error('Batch size limit exceeded (max 200 operations per request).');
  }

  for (const item of operations) {
    assertOperationalPermission(session, item);
  }

  await db.runTransaction(async (tx) => {
    // Pre-read existing documents for branch-scope enforcement & cheque uniqueness guards
    const existingRefs = operations.map((item) => db.collection(item.collection).doc(item.docId));
    const existingSnaps = await Promise.all(existingRefs.map((r) => tx.get(r)));

    for (let i = 0; i < operations.length; i += 1) {
      const item = operations[i];
      const existingSnap = existingSnaps[i];
      if (existingSnap?.exists) {
        const existingData = existingSnap.data() || {};
        const existingBranch = String(
          existingData.locationId || existingData.fromLocationId || existingData.branchId || ''
        );
        if (existingBranch && !userHasBranchAccess(session, existingBranch)) {
          throw new Error(
            `BRANCH_SCOPE_DENIED: Existing document "${item.collection}/${item.docId}" belongs to branch "${existingBranch}".`
          );
        }
        // Prevent branch_admin/anyone from silently reassigning an existing record to another branch
        if (item.data?.locationId && !userHasBranchAccess(session, String(item.data.locationId))) {
          throw new Error(
            `BRANCH_SCOPE_DENIED: Cannot reassign "${item.collection}/${item.docId}" to branch "${item.data.locationId}".`
          );
        }
        // Prevent non-manager from modifying another cashier's shift
        if (
          item.collection === 'posShifts' &&
          !MANAGER_OR_ADMIN_ROLES.has(session.role) &&
          existingData.cashierId &&
          String(existingData.cashierId) !== session.staffId
        ) {
          throw new Error(
            `RBAC_FORBIDDEN: Cannot modify another cashier's shift "${item.docId}".`
          );
        }

        // SEC V16: Block stale overwrites / resurrection on already-committed authoritative ERP records
        if (item.op === 'set' && item.data) {
          if (item.collection === 'bankAccounts') {
            const changedBankFin = ['currentBalance', 'balance', 'openingBalance', 'availableBalance'].find(
              (k) =>
                item.data![k] !== undefined &&
                Number(item.data![k] ?? 0) !== Number(existingData[k] ?? 0)
            );
            if (changedBankFin) {
              throw new Error(
                `MUTATION_VIA_ATOMIC_ERP_ONLY: Cannot overwrite bank account balance field "${changedBankFin}" via /api/erp/operational/commit.`
              );
            }
          }
          if (item.collection === 'tailoringOrders') {
            const changedTailoringFin = Object.keys(item.data).find((k) => {
              if (!PROTECTED_TAILORING_FIN_FIELDS.has(k)) return false;
              return JSON.stringify(item.data![k] ?? null) !== JSON.stringify(existingData[k] ?? null);
            });
            if (changedTailoringFin) {
              throw new Error(
                `MUTATION_VIA_ATOMIC_ERP_ONLY: Cannot overwrite existing tailoring order field "${changedTailoringFin}" via /api/erp/operational/commit.`
              );
            }
          }
          if (item.collection === 'customerCreditAccounts') {
            const changedFin = Object.keys(item.data).find((k) => {
              if (!PROTECTED_CREDIT_ACCOUNT_FIELDS.has(k)) return false;
              return JSON.stringify(item.data![k] ?? null) !== JSON.stringify(existingData[k] ?? null);
            });
            if (changedFin) {
              throw new Error(
                `MUTATION_VIA_ATOMIC_ERP_ONLY: Cannot overwrite existing credit account field "${changedFin}" via /api/erp/operational/commit.`
              );
            }
          }
          if (item.collection === 'sales') {
            const statusUpper = String(existingData.status || '').toUpperCase();
            const isVoided = statusUpper === 'VOIDED' || Boolean(existingData.isVoided);
            const changedSaleField = Object.keys(item.data).find((k) => {
              if (!PROTECTED_SALE_FIELDS.has(k)) return false;
              return JSON.stringify(item.data![k] ?? null) !== JSON.stringify(existingData[k] ?? null);
            });
            if (isVoided && changedSaleField) {
              throw new Error(
                `MUTATION_VIA_ATOMIC_ERP_ONLY: Cannot mutate or resurrect voided sale "${item.docId}" (field "${changedSaleField}").`
              );
            }
            if (changedSaleField) {
              throw new Error(
                `MUTATION_VIA_ATOMIC_ERP_ONLY: Cannot overwrite committed sale field "${changedSaleField}" via /api/erp/operational/commit.`
              );
            }
          }
          if (item.collection === 'returns') {
            const changedRetField = Object.keys(item.data).find((k) => {
              if (!PROTECTED_RETURN_FIELDS.has(k)) return false;
              return JSON.stringify(item.data![k] ?? null) !== JSON.stringify(existingData[k] ?? null);
            });
            if (changedRetField) {
              throw new Error(
                `MUTATION_VIA_ATOMIC_ERP_ONLY: Cannot overwrite committed return field "${changedRetField}" via /api/erp/operational/commit.`
              );
            }
          }
          if (item.collection === 'fiscalPeriods') {
            const prevStatus = String(existingData.status || '').toLowerCase();
            const nextStatus = item.data.status !== undefined ? String(item.data.status).toLowerCase() : prevStatus;
            if (prevStatus === 'closed' && nextStatus !== 'closed') {
              throw new Error(
                `FISCAL_PERIOD_REOPEN_FORBIDDEN: Closed fiscal period "${item.docId}" cannot be reopened via /api/erp/operational/commit.`
              );
            }
            if (nextStatus === 'closed' && prevStatus !== 'closed') {
              throw new Error(
                `MUTATION_VIA_ATOMIC_ERP_ONLY: Fiscal period "${item.docId}" must be closed via /api/erp/accounting/close-period.`
              );
            }
            if (item.data.status !== undefined && nextStatus !== 'open' && nextStatus !== 'closed') {
              throw new Error(`INVALID_FISCAL_PERIOD_STATUS: Invalid status "${String(item.data.status)}".`);
            }
          }
          if (item.collection === 'cheques') {
            const protectedChequeFields = ['status', 'amount', 'type', 'locationId', 'partyId', 'chequeNumber'];
            const changedChqField = protectedChequeFields.find(
              (k) =>
                item.data![k] !== undefined &&
                JSON.stringify(item.data![k] ?? null) !== JSON.stringify(existingData[k] ?? null)
            );
            if (changedChqField) {
              throw new Error(
                `MUTATION_VIA_ATOMIC_ERP_ONLY: Cheque field "${changedChqField}" cannot be mutated via /api/erp/operational/commit. Use /api/erp/cheques/status.`
              );
            }
          }
          if (item.collection === 'inwardPurchaseOrders') {
            const nextPoStatus = item.data.status !== undefined ? String(item.data.status) : undefined;
            const prevPoStatus = String(existingData.status || '');
            if (
              nextPoStatus !== undefined &&
              nextPoStatus !== prevPoStatus &&
              (nextPoStatus === 'fully_received' || nextPoStatus === 'partially_received' || prevPoStatus === 'cancelled' || prevPoStatus === 'fully_received')
            ) {
              throw new Error(
                `MUTATION_VIA_ATOMIC_ERP_ONLY: PO status transition "${prevPoStatus}" -> "${nextPoStatus}" must go through /api/erp/purchasing/grn.`
              );
            }
          }
          if (item.collection === 'stockTransfers' || item.collection === 'stockTransferNotes') {
            const changedTransferField = Object.keys(item.data).find((k) => {
              if (!PROTECTED_TRANSFER_IMMUTABLE_FIELDS.has(k)) return false;
              return JSON.stringify(item.data![k] ?? null) !== JSON.stringify(existingData[k] ?? null);
            });
            if (changedTransferField) {
              throw new Error(
                `MUTATION_VIA_ATOMIC_ERP_ONLY: Transfer field "${changedTransferField}" on "${item.docId}" cannot be mutated via /api/erp/operational/commit. Use /api/erp/transfers/*.`
              );
            }
          }
          if (item.collection === 'goodsReceivedNotes') {
            const changedGrnField = Object.keys(item.data).find((k) => {
              if (!PROTECTED_GRN_IMMUTABLE_FIELDS.has(k)) return false;
              return JSON.stringify(item.data![k] ?? null) !== JSON.stringify(existingData[k] ?? null);
            });
            if (changedGrnField) {
              throw new Error(
                `MUTATION_VIA_ATOMIC_ERP_ONLY: Cannot overwrite committed GRN "${item.docId}" (field "${changedGrnField}").`
              );
            }
          }
          if (
            item.collection === 'cashTransactions' ||
            item.collection === 'supplierTransactions' ||
            item.collection === 'customerCreditTxs' ||
            item.collection === 'returns'
          ) {
            const changedTxField = Object.keys(item.data).find((k) => {
              if (!PROTECTED_TX_AMOUNT_FIELDS.has(k)) return false;
              return JSON.stringify(item.data![k] ?? null) !== JSON.stringify(existingData[k] ?? null);
            });
            if (changedTxField) {
              throw new Error(
                `MUTATION_VIA_ATOMIC_ERP_ONLY: Cannot overwrite committed ledger field "${changedTxField}" on "${item.collection}/${item.docId}".`
              );
            }
          }
        }
      }
    }

    const chequeGuards: Array<{
      item: OperationalMutationItem;
      guardRef: FirestoreDocRefLike;
    }> = [];
    for (const item of operations) {
      if (item.op === 'set' && item.collection === 'cheques' && item.data?.chequeNumber) {
        chequeGuards.push({
          item,
          guardRef: db
            .collection('syncIdempotencyKeys')
            .doc(`chq_num_${item.data.chequeNumber}`),
        });
      }
    }
    const guardSnaps = await Promise.all(chequeGuards.map((g) => tx.get(g.guardRef)));
    for (let i = 0; i < chequeGuards.length; i += 1) {
      const snap = guardSnaps[i];
      const { item } = chequeGuards[i];
      if (snap.exists && snap.data()?.resultDocId !== item.docId) {
        throw new Error(
          `DUPLICATE_CHEQUE: Cheque #${item.data?.chequeNumber} is already recorded.`
        );
      }
    }

    for (let i = 0; i < chequeGuards.length; i += 1) {
      const { item, guardRef } = chequeGuards[i];
      tx.set(guardRef, {
        idempotencyKey: `chq_num_${item.data?.chequeNumber}`,
        operationType: 'cheque_unique',
        status: 'applied',
        resultDocId: item.docId,
        processedAt: new Date().toISOString(),
      });
    }

    for (const item of operations) {
      const ref = db.collection(item.collection).doc(item.docId);
      if (item.op === 'delete') {
        tx.delete(ref);
      } else {
        const cleanData = sanitizeFirestoreAdminData(item.data || {});
        if (item.collection === 'staffUsers') {
          // Only self lastLogin is ever writable via operational/commit
          const serverLoginStamp = {
            id: session.staffId,
            lastLogin: new Date().toISOString(),
          };
          tx.set(ref, serverLoginStamp, { merge: true });
          continue;
        }
        tx.set(ref, cleanData, item.merge !== false ? { merge: true } : undefined);
      }
    }

    // ALWAYS write a server-generated immutable audit record for every operational commit
    const firstOp = operations[0];
    const aud = buildImmutableAuditEvent({
      actorId: session.staffId,
      actorName: session.name || session.username,
      actorRole: session.role,
      branchId: session.assignedLocationId || (session.role === 'super_admin' ? 'all' : 'unassigned'),
      action: `OPERATIONAL_${firstOp.collection.toUpperCase()}_${firstOp.op.toUpperCase()}`,
      targetEntity: firstOp.collection,
      targetId: firstOp.docId,
      reason: auditNote || `Operational batch (${operations.length} item(s))`,
      newValue: {
        count: operations.length,
        collections: Array.from(new Set(operations.map((o) => o.collection))),
      },
    });
    tx.set(db.collection('auditEvents').doc(aud.id), sanitizeFirestoreAdminData(aud));
  });

  return { appliedCount: operations.length };
}

// ============================================================================
// 19. Server-Side Migration Push & Super Admin Wipe
// ============================================================================
const ALLOWED_MIGRATION_COLLECTIONS = new Set([
  'fabrics',
  'staffUsers',
  'storeSettings',
  'locations',
  'customers',
  'customerCreditAccounts',
  'customerCreditTxs',
  'suppliers',
  'supplierTransactions',
  'supplierPaymentReminders',
  'vendorReturns',
  'rfqs',
  'supplierQuotations',
  'purchaseOrders',
  'supplierInvoices',
  'paymentAllocations',
  'sales',
  'returns',
  'returnVouchers',
  'cashTransactions',
  'cheques',
  'bankAccounts',
  'posShifts',
  'dayClosingReports',
  'inwardPurchaseOrders',
  'goodsReceivedNotes',
  'stockTransferNotes',
  'stockTransfers',
  'tailoringOrders',
  'wholesaleOrders',
  'storefrontOrders',
  'storefrontSessions',
  'fabricRemnants',
  'handExchanges',
  'interBranchSettlements',
  'chartOfAccounts',
  'fiscalPeriods',
  'journalEntries',
  'journalLines',
  'stockBalances',
  'stockMovements',
  'inventoryCostSnapshots',
  'auditEvents',
  'activityLogs',
  'warehouseLocations',
  'pricingRules',
  'systemAlerts',
  'floatDiscrepancyAlerts',
  'branchChats',
  'whatsAppNotifications',
  'whatsAppCampaigns',
  'whatsAppCrmRules',
]);

export async function exportAllFirestoreAdmin(params: {
  db: FirestoreAdminLike;
}): Promise<{
  collections: Record<string, Array<{ id: string; data: Record<string, any> }>>;
  totalRecords: number;
  errors: string[];
}> {
  const { db } = params;
  const collections: Record<string, Array<{ id: string; data: Record<string, any> }>> = {};
  let totalRecords = 0;
  const errors: string[] = [];

  for (const colName of ALLOWED_MIGRATION_COLLECTIONS) {
    try {
      const snap = await db.collection(colName).get();
      const docs: Array<{ id: string; data: Record<string, any> }> = [];
      for (const docSnap of snap.docs || []) {
        const rawData = typeof docSnap.data === 'function' ? docSnap.data() : docSnap.data;
        if (!rawData || typeof rawData !== 'object') continue;
        const cleanData = { ...rawData };
        if (colName === 'staffUsers') {
          delete cleanData.password;
          delete cleanData.pin;
          delete cleanData.passwordHash;
          delete cleanData.pinHash;
          delete cleanData.credentialSalt;
          delete cleanData.sessionToken;
        } else if (colName === 'storeSettings') {
          if (cleanData.databaseConfig && typeof cleanData.databaseConfig === 'object') {
            cleanData.databaseConfig = {
              ...cleanData.databaseConfig,
              password: '',
              connectionUri:
                typeof cleanData.databaseConfig.connectionUri === 'string' && cleanData.databaseConfig.connectionUri
                  ? cleanData.databaseConfig.connectionUri.replace(/:([^:@]+)@/, ':***@')
                  : '',
            };
          }
          if (cleanData.dummyAdminSettings && typeof cleanData.dummyAdminSettings === 'object') {
            cleanData.dummyAdminSettings = {
              ...cleanData.dummyAdminSettings,
              password: '',
              pin: '',
            };
          }
          if (cleanData.whatsAppSettings && typeof cleanData.whatsAppSettings === 'object') {
            const cleanWa = { ...cleanData.whatsAppSettings };
            delete cleanWa.metaAccessToken;
            delete cleanWa.twilioAuthToken;
            delete cleanWa.customWebhookSecret;
            cleanData.whatsAppSettings = cleanWa;
          }
        }
        docs.push({ id: String(docSnap.id), data: cleanData });
      }
      collections[colName] = docs;
      totalRecords += docs.length;
    } catch (err: any) {
      collections[colName] = [];
      errors.push(`${colName}: ${err?.message || 'read failed'}`);
    }
  }

  return { collections, totalRecords, errors };
}

export async function pushMigrationToFirestoreAdmin(params: {
  db: FirestoreAdminLike;
  collections: Record<string, Array<{ id: string; data: Record<string, any> }>>;
}): Promise<{ successCount: number; errorCount: number }> {
  const { db, collections } = params;
  let successCount = 0;
  let errorCount = 0;

  for (const [colName, docs] of Object.entries(collections || {})) {
    if (!ALLOWED_MIGRATION_COLLECTIONS.has(colName) || !Array.isArray(docs)) continue;

    if (colName === 'staffUsers') {
      for (const item of docs) {
        if (!item?.id || !isValidFirestoreDocId(item.id)) {
          errorCount += 1;
          continue;
        }
        try {
          const rawPwd =
            item.data?.password && !String(item.data.password).startsWith('[SECURED_')
              ? String(item.data.password)
              : undefined;
          const rawPin =
            item.data?.pin && !String(item.data.pin).startsWith('[SECURED_')
              ? String(item.data.pin)
              : undefined;
          await upsertFirestoreStaffWithCredentials({
            db,
            staffUser: { ...item.data, id: item.id },
            password: rawPwd,
            pin: rawPin,
          });
          successCount += 1;
        } catch {
          errorCount += 1;
        }
      }
      continue;
    }

    const CHUNK = 350;
    for (let i = 0; i < docs.length; i += CHUNK) {
      const slice = docs.slice(i, i + CHUNK).filter((d) => d?.id && isValidFirestoreDocId(d.id));
      if (slice.length === 0) continue;
      try {
        await db.runTransaction(async (tx) => {
          for (const d of slice) {
            tx.set(
              db.collection(colName).doc(d.id),
              sanitizeFirestoreAdminData(d.data || {}),
              { merge: true }
            );
          }
        });
        successCount += slice.length;
      } catch {
        errorCount += slice.length;
      }
    }
  }

  return { successCount, errorCount };
}

const WIPE_OPERATIONAL_FIRESTORE_COLLECTIONS = [
  'sales',
  'returns',
  'returnVouchers',
  'customerCreditAccounts',
  'customerCreditTxs',
  'customers',
  'suppliers',
  'supplierTransactions',
  'supplierInvoices',
  'paymentAllocations',
  'inwardPurchaseOrders',
  'goodsReceivedNotes',
  'stockTransferNotes',
  'stockTransfers',
  'tailoringOrders',
  'wholesaleOrders',
  'fabricRemnants',
  'handExchanges',
  'interBranchSettlements',
  'cashTransactions',
  'cheques',
  'posShifts',
  'bankAccounts',
  'fabrics',
  'journalEntries',
  'journalLines',
  'stockBalances',
  'stockMovements',
  'inventoryCostSnapshots',
  'syncIdempotencyKeys',
  'fiscalPeriods',
  'rfqs',
  'supplierQuotations',
  'storefrontOrders',
  'branchChats',
  'storefrontVisitors',
  'storefrontSessions',
  'floatDiscrepancyAlerts',
  'systemAlerts',
  'dayClosingReports',
  'supplierPaymentReminders',
  'vendorReturns',
  'whatsAppNotifications',
  'whatsAppCampaigns',
  'whatsAppCrmRules',
];

export async function wipeOperationalFirestoreAdmin(params: {
  db: FirestoreAdminLike;
  preserveStaffId?: string;
}): Promise<{ deletedCount: number; errors: string[] }> {
  const { db, preserveStaffId } = params;
  let deletedCount = 0;
  const errors: string[] = [];

  for (const colName of WIPE_OPERATIONAL_FIRESTORE_COLLECTIONS) {
    try {
      const snap = await db.collection(colName).get();
      if (snap.empty) continue;
      const docs = snap.docs;
      const CHUNK = 350;
      for (let i = 0; i < docs.length; i += CHUNK) {
        const slice = docs.slice(i, i + CHUNK);
        await db.runTransaction(async (tx) => {
          for (const d of slice) {
            tx.delete(db.collection(colName).doc(d.id));
          }
        });
        deletedCount += slice.length;
      }
    } catch (err: any) {
      errors.push(`${colName}: ${err?.message || 'wipe failed'}`);
    }
  }

  // Delete non-preserved staff profiles & credentials
  if (preserveStaffId && isValidFirestoreDocId(preserveStaffId)) {
    try {
      const staffSnap = await db.collection('staffUsers').get();
      const nonPreserved = staffSnap.docs.filter((d) => d.id !== preserveStaffId);
      if (nonPreserved.length > 0) {
        await db.runTransaction(async (tx) => {
          for (const d of nonPreserved) {
            tx.delete(db.collection('staffUsers').doc(d.id));
            tx.delete(db.collection('staffCredentialsPrivate').doc(d.id));
          }
        });
        deletedCount += nonPreserved.length;
      }
    } catch (err: any) {
      errors.push(`staffUsers cleanup: ${err?.message || 'failed'}`);
    }
  }

  return { deletedCount, errors };
}
