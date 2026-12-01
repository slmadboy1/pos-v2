import { doc, runTransaction } from 'firebase/firestore';
import {
  db,
  ensureAuthReady,
  waitForTerminalSessionReady,
  sanitizeFirestorePayload,
  OperationType,
  handleFirestoreError,
} from './firebase';
import { isFirestoreActive, recordBlockedCrossDatabaseAttempt } from './databaseRouter';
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
import { normalizeSaleLineItem } from '../erp/canonicalContracts';
import {
  CreatePostedJournalInput,
  buildPeriodClosingJournalInput,
} from '../erp/accountingEngine';
import { buildImmutableAuditEvent } from '../erp/auditEngine';
import { deriveLegacyStockByLocation, makeStockBalanceId } from '../erp/stockLedgerEngine';
import { getDefaultWarehouseId } from '../erp/warehouseEngine';

export interface FirestoreAtomicResult<T = any> {
  success: boolean;
  duplicate?: boolean;
  data?: T;
  delta?: ErpMutationDelta;
  error?: string;
}

function roundMoney(val: number): number {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

function roundQty(val: number): number {
  return Math.round((Number(val || 0) + Number.EPSILON) * 10000) / 10000;
}

function getPeriodId(dateIso?: string): string {
  return `fp_${(dateIso || new Date().toISOString()).slice(0, 7)}`;
}

function writeErpDeltaToTransaction(
  tx: Parameters<Parameters<typeof runTransaction>[1]>[0],
  delta: ErpMutationDelta,
  idempotencyKey?: string
) {
  for (const sb of delta.newBalances) {
    tx.set(
      doc(db, 'stockBalances', sb.id),
      sanitizeFirestorePayload(
        idempotencyKey ? { ...sb, lastIdempotencyKey: idempotencyKey } : sb
      ),
      { merge: true }
    );
  }
  for (const sm of delta.newMovements) {
    tx.set(
      doc(db, 'stockMovements', sm.id),
      sanitizeFirestorePayload(
        idempotencyKey ? { ...sm, idempotencyKey } : sm
      )
    );
  }
  for (const cs of delta.newCostSnapshots) {
    tx.set(
      doc(db, 'inventoryCostSnapshots', cs.id),
      sanitizeFirestorePayload(
        idempotencyKey ? { ...cs, idempotencyKey } : cs
      )
    );
  }
  for (const je of delta.newJournalEntries) {
    tx.set(
      doc(db, 'journalEntries', je.id),
      sanitizeFirestorePayload(
        idempotencyKey ? { ...je, idempotencyKey } : je
      )
    );
  }
  for (const jl of delta.newJournalLines) {
    tx.set(
      doc(db, 'journalLines', jl.id),
      sanitizeFirestorePayload(
        idempotencyKey ? { ...jl, idempotencyKey } : jl
      )
    );
  }
  for (const ae of delta.newAuditEvents) {
    tx.set(
      doc(db, 'auditEvents', ae.id),
      sanitizeFirestorePayload(
        idempotencyKey ? { ...ae, idempotencyKey } : ae
      )
    );
  }
}

function writeIdempotencyApplied(
  tx: Parameters<Parameters<typeof runTransaction>[1]>[0],
  idempotencyKey: string,
  operationType: string,
  resultDocId: string
) {
  const rec: SyncIdempotencyRecord = {
    idempotencyKey,
    operationType,
    status: 'applied',
    resultDocId,
    processedAt: new Date().toISOString(),
  };
  tx.set(doc(db, 'syncIdempotencyKeys', idempotencyKey), sanitizeFirestorePayload(rec));
}

function mergeLivePeriod(periods: FiscalPeriod[], periodSnapData?: FiscalPeriod | null): FiscalPeriod[] {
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

function wrapTxError(err: unknown, path: string): { success: false; error: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
    try {
      handleFirestoreError(err, OperationType.WRITE, path);
    } catch (wrapped: any) {
      return { success: false, error: wrapped?.message || msg };
    }
  }
  return { success: false, error: msg };
}

/**
 * 1. Atomic POS Sale (stock deduction + AVCO + COGS JE + customer loyalty/AR + shift drawer + vouchers + audit)
 */
export async function executeFirestoreAtomicSale(params: {
  snapshot: ErpLedgerContextSnapshot;
  sale: SaleTransaction;
  policy?: ErpExecutionPolicy;
  activeShift?: PosShift;
  cashTx?: CashTransaction;
  customerCreditTx?: CustomerCreditTransaction;
  customerUpdate?: Customer;
  creditAccountUpdate?: CustomerCreditAccount;
  redeemedVouchers?: ReturnVoucher[];
  chequeRecord?: ChequeRecord;
  interBranchSettlements?: InterBranchSettlementEntry[];
  updatedOrigSales?: Array<{ id: string; returnStatus: SaleTransaction['returnStatus'] }>;
}): Promise<FirestoreAtomicResult<{ updatedSale: SaleTransaction }>> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const { sale } = params;
  const idemKey = sale.idempotencyKey || `sale_${sale.id}`;
  const periodId = getPeriodId(sale.date);

  try {
    const result = await runTransaction(db, async (tx) => {
      // Phase 1: ALL reads upfront
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const periodRef = doc(db, 'fiscalPeriods', periodId);
      const uniqueFabIds = Array.from(
        new Set((sale.items || []).map((i) => i.fabric?.id).filter(Boolean) as string[])
      );
      const balanceKeys = Array.from(
        new Set(
          (sale.items || [])
            .filter((i) => i.fabric?.id)
            .map((i) =>
              makeStockBalanceId(
                i.fabric.id,
                i.selectedVariantId || 'base',
                getDefaultWarehouseId(sale.locationId, i.isReturn ? 'returns' : 'showroom')
              )
            )
        )
      );

      const fabRefs = uniqueFabIds.map((id) => doc(db, 'fabrics', id));
      const balRefs = balanceKeys.map((id) => doc(db, 'stockBalances', id));
      const custRef = sale.customerId ? doc(db, 'customers', sale.customerId) : null;
      const creditAccRef =
        sale.customerId && params.creditAccountUpdate
          ? doc(db, 'customerCreditAccounts', sale.customerId)
          : null;
      const shiftRef = params.activeShift ? doc(db, 'posShifts', params.activeShift.id) : null;
      const voucherRefs = (params.redeemedVouchers || []).map((v) => doc(db, 'returnVouchers', v.id));
      const chqGuardRef =
        params.chequeRecord?.chequeNumber
          ? doc(db, 'syncIdempotencyKeys', `chq_num_${params.chequeRecord.chequeNumber}`)
          : null;

      const [
        idemSnap,
        periodSnap,
        fabSnaps,
        balSnaps,
        custSnap,
        creditAccSnap,
        shiftSnap,
        voucherSnaps,
        chqGuardSnap,
      ] = await Promise.all([
        tx.get(idemRef),
        tx.get(periodRef),
        Promise.all(fabRefs.map((r) => tx.get(r))),
        Promise.all(balRefs.map((r) => tx.get(r))),
        custRef ? tx.get(custRef) : Promise.resolve(null),
        creditAccRef ? tx.get(creditAccRef) : Promise.resolve(null),
        shiftRef ? tx.get(shiftRef) : Promise.resolve(null),
        Promise.all(voucherRefs.map((r) => tx.get(r))),
        chqGuardRef ? tx.get(chqGuardRef) : Promise.resolve(null),
      ]);

      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        return { duplicate: true, updatedSale: sale };
      }

      if (chqGuardSnap?.exists() && chqGuardSnap.data()?.resultDocId !== params.chequeRecord?.id) {
        throw new Error(
          `DUPLICATE_CHEQUE: Cheque #${params.chequeRecord?.chequeNumber} is already recorded.`
        );
      }

      const livePeriods = mergeLivePeriod(
        params.snapshot.fiscalPeriods,
        periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : null
      );
      const liveFabrics = mergeLiveFabrics(
        params.snapshot.fabrics,
        fabSnaps.map((s) => (s.exists() ? (s.data() as FabricItem) : null))
      );
      const liveBalances = mergeLiveBalances(
        params.snapshot.stockBalances,
        balSnaps.map((s) => (s.exists() ? (s.data() as StockBalance) : null))
      );

      const liveSnapshot: ErpLedgerContextSnapshot = {
        ...params.snapshot,
        fiscalPeriods: livePeriods,
        fabrics: liveFabrics,
        stockBalances: liveBalances,
      };

      // Phase 2: Pure domain computation & validation (throws on closed period / insufficient stock / unbalanced JE)
      const delta = orchestrateSaleErpEffects(liveSnapshot, sale, params.policy || {});

      const creditAdd = roundMoney(sale.payments?.creditHandExchange || 0);
      const liveCust = custSnap?.exists() ? (custSnap.data() as Customer) : params.customerUpdate;
      const liveAcc = creditAccSnap?.exists()
        ? (creditAccSnap.data() as CustomerCreditAccount)
        : params.creditAccountUpdate;
      const prevCreditBal = roundMoney(
        Number(liveAcc?.outstandingBalance ?? liveCust?.outstandingBalance ?? 0)
      );
      const nextCreditBal = roundMoney(prevCreditBal + creditAdd);
      if (creditAdd > 0 && liveAcc) {
        if (liveAcc.isBlocked) {
          throw new Error(`CREDIT_LIMIT_BLOCKED: Customer credit account for "${sale.customerId}" is blocked.`);
        }
        const limit = Number(liveAcc.creditLimit ?? liveCust?.creditLimit ?? 0);
        if (limit > 0 && nextCreditBal > limit + 0.01) {
          throw new Error(
            `CREDIT_LIMIT_EXCEEDED: Credit total ${nextCreditBal.toFixed(2)} exceeds limit ${limit.toFixed(2)}.`
          );
        }
      }

      // Phase 3: Atomic writes
      tx.set(doc(db, 'sales', delta.updatedSale.id), sanitizeFirestorePayload(delta.updatedSale));

      for (const fabId of uniqueFabIds) {
        const baseFab = liveFabrics.find((f) => f.id === fabId);
        if (baseFab) {
          const updatedFab = applyDeltaToFabricDoc(baseFab, delta.newBalances);
          tx.set(doc(db, 'fabrics', fabId), sanitizeFirestorePayload(updatedFab), { merge: true });
        }
      }

      if (custRef && liveCust) {
        const ptsDelta = (sale.loyaltyPointsEarned || 0) - (sale.loyaltyPointsUsed || 0);
        const nextCust: Customer = {
          ...liveCust,
          outstandingBalance: roundMoney((liveCust.outstandingBalance || 0) + creditAdd),
          totalPurchases: roundMoney((liveCust.totalPurchases || 0) + sale.grandTotal),
          loyaltyPoints: Math.max(0, Number(liveCust.loyaltyPoints || 0) + ptsDelta),
        };
        tx.set(custRef, sanitizeFirestorePayload(nextCust), { merge: true });
      }

      if (creditAccRef && liveAcc) {
        const nextAcc: CustomerCreditAccount = {
          ...liveAcc,
          totalCreditSales: roundMoney((liveAcc.totalCreditSales || 0) + creditAdd),
          outstandingBalance: nextCreditBal,
        };
        tx.set(creditAccRef, sanitizeFirestorePayload(nextAcc), { merge: true });
      }

      if (params.customerCreditTx) {
        tx.set(
          doc(db, 'customerCreditTxs', params.customerCreditTx.id),
          sanitizeFirestorePayload({
            ...params.customerCreditTx,
            balanceAfter: nextCreditBal,
          })
        );
      }

      if (shiftRef && params.activeShift) {
        const liveShift = shiftSnap?.exists() ? (shiftSnap.data() as PosShift) : params.activeShift;
        const cashNet = roundMoney(Math.max(0, (sale.payments?.cash || 0) - (sale.balanceGiven || 0)));
        const cardNet = roundMoney((sale.payments?.card || 0) + (sale.payments?.upiOnline || 0));
        const chequeNet = roundMoney(sale.payments?.cheque || 0);
        const creditNet = roundMoney(sale.payments?.creditHandExchange || 0);
        const nextShift: PosShift = {
          ...liveShift,
          cashSales: roundMoney((liveShift.cashSales || 0) + cashNet),
          cardSales: roundMoney((liveShift.cardSales || 0) + cardNet),
          creditSales: roundMoney((liveShift.creditSales || 0) + creditNet),
          chequeSales: roundMoney((liveShift.chequeSales || 0) + chequeNet),
          totalSalesAmount: roundMoney((liveShift.totalSalesAmount || 0) + sale.grandTotal),
          expectedCashAtClose: roundMoney((liveShift.expectedCashAtClose || 0) + cashNet),
          totalBillsProcessed: Number(liveShift.totalBillsProcessed || 0) + 1,
        };
        tx.set(shiftRef, sanitizeFirestorePayload(nextShift), { merge: true });
      }

      if (params.cashTx) {
        tx.set(doc(db, 'cashTransactions', params.cashTx.id), sanitizeFirestorePayload(params.cashTx));
      }

      if (params.chequeRecord) {
        tx.set(doc(db, 'cheques', params.chequeRecord.id), sanitizeFirestorePayload(params.chequeRecord));
        if (chqGuardRef) {
          writeIdempotencyApplied(tx, `chq_num_${params.chequeRecord.chequeNumber}`, 'cheque_unique', params.chequeRecord.id);
        }
      }

      for (let i = 0; i < (params.redeemedVouchers || []).length; i++) {
        const vUpdate = params.redeemedVouchers![i];
        const vSnap = voucherSnaps[i];
        if (vSnap?.exists()) {
          const liveV = vSnap.data() as ReturnVoucher;
          const usedAmt = roundMoney(
            sale.appliedReturnVouchers?.find((a) => a.voucherId === liveV.id)?.redeemedAmount || 0
          );
          const nextRem = roundMoney(Math.max(0, (liveV.remainingBalance || 0) - usedAmt));
          tx.set(
            voucherRefs[i],
            sanitizeFirestorePayload({
              ...liveV,
              remainingBalance: nextRem,
              status: nextRem <= 0.01 ? 'redeemed' : 'partially_redeemed',
              redemptions: vUpdate.redemptions,
            }),
            { merge: true }
          );
        } else {
          tx.set(voucherRefs[i], sanitizeFirestorePayload(vUpdate), { merge: true });
        }
      }

      for (const ibs of params.interBranchSettlements || []) {
        tx.set(doc(db, 'interBranchSettlements', ibs.id), sanitizeFirestorePayload(ibs));
      }

      for (const origUpd of params.updatedOrigSales || []) {
        if (origUpd.id && origUpd.returnStatus) {
          tx.set(
            doc(db, 'sales', origUpd.id),
            sanitizeFirestorePayload({ returnStatus: origUpd.returnStatus }),
            { merge: true }
          );
        }
      }

      writeErpDeltaToTransaction(tx, delta, idemKey);
      writeIdempotencyApplied(tx, idemKey, 'sale', delta.updatedSale.id);

      return { duplicate: false, delta, updatedSale: delta.updatedSale };
    });

    return {
      success: true,
      duplicate: result.duplicate,
      data: { updatedSale: result.updatedSale },
      delta: result.delta,
    };
  } catch (err) {
    return wrapTxError(err, `sales/${sale.id}`);
  }
}

/**
 * 2. Atomic Return / Exchange / Deferred Voucher
 */
export async function executeFirestoreAtomicReturn(params: {
  snapshot: ErpLedgerContextSnapshot;
  ret: ReturnExchangeRecord;
  originalSale?: SaleTransaction;
  origReturnStatus?: SaleTransaction['returnStatus'];
  policy?: ErpExecutionPolicy;
  issuedVoucher?: ReturnVoucher;
  customerCreditTx?: CustomerCreditTransaction;
  creditAccountFallback?: CustomerCreditAccount;
  cashTx?: CashTransaction;
  shiftUpdate?: PosShift;
  interBranchSettlement?: InterBranchSettlementEntry;
}): Promise<FirestoreAtomicResult<ReturnExchangeRecord>> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const { ret } = params;
  const idemKey = `return_${ret.id}`;
  const periodId = getPeriodId(ret.date);

  try {
    const res = await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const periodRef = doc(db, 'fiscalPeriods', periodId);
      const origSaleRef = ret.originalSaleId ? doc(db, 'sales', ret.originalSaleId) : null;
      const custRef = ret.customerId ? doc(db, 'customers', ret.customerId) : null;
      const creditAccRef =
        ret.customerId && params.customerCreditTx
          ? doc(db, 'customerCreditAccounts', ret.customerId)
          : null;
      const shiftRef = params.shiftUpdate ? doc(db, 'posShifts', params.shiftUpdate.id) : null;

      const allFabIds = Array.from(
        new Set([
          ...(ret.returnedItems || []).map((r) => r.fabricId),
          ...(ret.exchangeItems || []).map((e) => e.fabric?.id).filter(Boolean) as string[],
        ])
      );
      const balIds = Array.from(
        new Set([
          ...(ret.returnedItems || []).map((r) =>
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

      const fabRefs = allFabIds.map((id) => doc(db, 'fabrics', id));
      const balRefs = balIds.map((id) => doc(db, 'stockBalances', id));

      const [
        idemSnap,
        periodSnap,
        origSaleSnap,
        custSnap,
        creditAccSnap,
        shiftSnap,
        fabSnaps,
        balSnaps,
      ] = await Promise.all([
        tx.get(idemRef),
        tx.get(periodRef),
        origSaleRef ? tx.get(origSaleRef) : Promise.resolve(null),
        custRef ? tx.get(custRef) : Promise.resolve(null),
        creditAccRef ? tx.get(creditAccRef) : Promise.resolve(null),
        shiftRef ? tx.get(shiftRef) : Promise.resolve(null),
        Promise.all(fabRefs.map((r) => tx.get(r))),
        Promise.all(balRefs.map((r) => tx.get(r))),
      ]);

      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        return { duplicate: true };
      }

      const livePeriods = mergeLivePeriod(
        params.snapshot.fiscalPeriods,
        periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : null
      );
      const liveFabrics = mergeLiveFabrics(
        params.snapshot.fabrics,
        fabSnaps.map((s) => (s.exists() ? (s.data() as FabricItem) : null))
      );
      const liveBalances = mergeLiveBalances(
        params.snapshot.stockBalances,
        balSnaps.map((s) => (s.exists() ? (s.data() as StockBalance) : null))
      );
      const liveOrigSale = origSaleSnap?.exists()
        ? (origSaleSnap.data() as SaleTransaction)
        : params.originalSale;

      const delta = orchestrateReturnErpEffects(
        {
          ...params.snapshot,
          fiscalPeriods: livePeriods,
          fabrics: liveFabrics,
          stockBalances: liveBalances,
        },
        ret,
        liveOrigSale,
        params.policy || {}
      );

      tx.set(doc(db, 'returns', ret.id), sanitizeFirestorePayload(ret));

      for (const fabId of allFabIds) {
        const baseFab = liveFabrics.find((f) => f.id === fabId);
        if (baseFab) {
          tx.set(
            doc(db, 'fabrics', fabId),
            sanitizeFirestorePayload(applyDeltaToFabricDoc(baseFab, delta.newBalances)),
            { merge: true }
          );
        }
      }

      if (origSaleRef && liveOrigSale) {
        tx.set(
          origSaleRef,
          sanitizeFirestorePayload({
            returnStatus:
              params.origReturnStatus ||
              (ret.type === 'exchange' ? 'exchanged' : 'partial_return'),
          }),
          { merge: true }
        );
      }

      if (params.issuedVoucher) {
        tx.set(
          doc(db, 'returnVouchers', params.issuedVoucher.id),
          sanitizeFirestorePayload(params.issuedVoucher)
        );
      }

      if (params.customerCreditTx && ret.customerId) {
        const creditAmt = roundMoney(ret.creditAdjustedAmount || ret.totalRefundValue || 0);
        tx.set(
          doc(db, 'customerCreditTxs', params.customerCreditTx.id),
          sanitizeFirestorePayload(params.customerCreditTx)
        );
        if (creditAccRef) {
          const liveAcc = creditAccSnap?.exists()
            ? (creditAccSnap.data() as CustomerCreditAccount)
            : params.creditAccountFallback || null;
          if (liveAcc) {
            tx.set(
              creditAccRef,
              sanitizeFirestorePayload({
                ...liveAcc,
                outstandingBalance: roundMoney(Math.max(0, (liveAcc.outstandingBalance || 0) - creditAmt)),
              }),
              { merge: true }
            );
          }
        }
        if (custRef) {
          const liveCust = custSnap?.exists() ? (custSnap.data() as Customer) : null;
          if (liveCust) {
            tx.set(
              custRef,
              sanitizeFirestorePayload({
                outstandingBalance: roundMoney(Math.max(0, (liveCust.outstandingBalance || 0) - creditAmt)),
              }),
              { merge: true }
            );
          }
        }
      }

      if (params.cashTx) {
        tx.set(doc(db, 'cashTransactions', params.cashTx.id), sanitizeFirestorePayload(params.cashTx));
      }

      if (shiftRef && params.shiftUpdate) {
        const liveShift = shiftSnap?.exists() ? (shiftSnap.data() as PosShift) : params.shiftUpdate;
        const cashOutAmt = roundMoney(params.cashTx?.amount || 0);
        tx.set(
          shiftRef,
          sanitizeFirestorePayload({
            ...liveShift,
            cashRefunds: roundMoney((liveShift.cashRefunds || 0) + cashOutAmt),
            expectedCashAtClose: roundMoney((liveShift.expectedCashAtClose || 0) - cashOutAmt),
          }),
          { merge: true }
        );
      }

      if (params.interBranchSettlement) {
        tx.set(
          doc(db, 'interBranchSettlements', params.interBranchSettlement.id),
          sanitizeFirestorePayload(params.interBranchSettlement)
        );
      }

      writeErpDeltaToTransaction(tx, delta, idemKey);
      writeIdempotencyApplied(tx, idemKey, 'return', ret.id);

      return { duplicate: false, delta };
    });

    return { success: true, duplicate: res.duplicate, data: ret, delta: res.delta };
  } catch (err) {
    return wrapTxError(err, `returns/${ret.id}`);
  }
}

/**
 * 3. Atomic GRN Receipt (stock_in + AVCO update + GRNI JE + PO status & receivedMeters update)
 */
export async function executeFirestoreAtomicGrn(params: {
  snapshot: ErpLedgerContextSnapshot;
  grn: GoodsReceivedNote;
  linkedPo?: InwardPurchaseOrder;
}): Promise<FirestoreAtomicResult<GoodsReceivedNote>> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const { grn } = params;
  const idemKey = `grn_${grn.id}`;
  const periodId = getPeriodId(grn.date);

  try {
    const res = await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const periodRef = doc(db, 'fiscalPeriods', periodId);
      const poRef = grn.purchaseOrderId ? doc(db, 'inwardPurchaseOrders', grn.purchaseOrderId) : null;
      const fabIds = Array.from(
        new Set((grn.items || []).map((i) => i.fabricIdTarget || i.fabricId).filter(Boolean) as string[])
      );
      const balIds = fabIds.map((fid) =>
        makeStockBalanceId(fid, 'base', getDefaultWarehouseId(grn.locationId, 'back_store'))
      );

      const [idemSnap, periodSnap, poSnap, fabSnaps, balSnaps] = await Promise.all([
        tx.get(idemRef),
        tx.get(periodRef),
        poRef ? tx.get(poRef) : Promise.resolve(null),
        Promise.all(fabIds.map((id) => tx.get(doc(db, 'fabrics', id)))),
        Promise.all(balIds.map((id) => tx.get(doc(db, 'stockBalances', id)))),
      ]);

      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        return { duplicate: true };
      }

      const livePeriods = mergeLivePeriod(
        params.snapshot.fiscalPeriods,
        periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : null
      );
      const liveFabrics = mergeLiveFabrics(
        params.snapshot.fabrics,
        fabSnaps.map((s) => (s.exists() ? (s.data() as FabricItem) : null))
      );
      const liveBalances = mergeLiveBalances(
        params.snapshot.stockBalances,
        balSnaps.map((s) => (s.exists() ? (s.data() as StockBalance) : null))
      );

      const delta = orchestrateGrnErpEffects(
        {
          ...params.snapshot,
          fiscalPeriods: livePeriods,
          fabrics: liveFabrics,
          stockBalances: liveBalances,
        },
        grn
      );

      tx.set(doc(db, 'goodsReceivedNotes', grn.id), sanitizeFirestorePayload(grn));

      for (const fabId of fabIds) {
        const baseFab = liveFabrics.find((f) => f.id === fabId);
        if (baseFab) {
          const updatedFab = applyDeltaToFabricDoc(baseFab, delta.newBalances);
          const matchedBal = delta.newBalances.find((b) => b.fabricId === fabId);
          tx.set(
            doc(db, 'fabrics', fabId),
            sanitizeFirestorePayload({
              ...updatedFab,
              ...(matchedBal ? { costPrice: matchedBal.avgUnitCost } : {}),
            }),
            { merge: true }
          );
        }
      }

      if (poRef) {
        const livePo = poSnap?.exists() ? (poSnap.data() as InwardPurchaseOrder) : params.linkedPo;
        if (livePo) {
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
            const nextRecv = roundQty((pi.receivedMeters || 0) + added);
            if (nextRecv > 0) anyReceived = true;
            if (nextRecv + 0.001 < Number(pi.orderedMeters || 0)) allReceived = false;
            return { ...pi, receivedMeters: nextRecv };
          });
          const nextStatus: InwardPurchaseOrder['status'] = allReceived
            ? 'fully_received'
            : anyReceived
            ? 'partially_received'
            : livePo.status;
          tx.set(
            poRef,
            sanitizeFirestorePayload({
              ...livePo,
              items: nextItems,
              status: nextStatus,
            }),
            { merge: true }
          );
        }
      }

      writeErpDeltaToTransaction(tx, delta, idemKey);
      writeIdempotencyApplied(tx, idemKey, 'po_receive', grn.id);

      return { duplicate: false, delta };
    });

    return { success: true, duplicate: res.duplicate, data: grn, delta: res.delta };
  } catch (err) {
    return wrapTxError(err, `goodsReceivedNotes/${grn.id}`);
  }
}

/**
 * 4. Atomic Supplier Invoice + 3-Way Match + GL AP Control (2010) & GRNI Clearance (2020)
 */
export async function executeFirestoreAtomicSupplierInvoice(params: {
  snapshot: ErpLedgerContextSnapshot;
  invoiceInput: Omit<SupplierInvoice, 'id' | 'invoiceNumber' | 'threeWayMatchStatus' | 'matchVarianceAmount' | 'createdAt' | 'createdBy' | 'journalEntryId'>;
  existingCount: number;
  po?: InwardPurchaseOrder;
  grn?: GoodsReceivedNote;
  existingInvoices?: SupplierInvoice[];
  approveOverride?: boolean;
}): Promise<FirestoreAtomicResult<{ invoice: SupplierInvoice }>> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const periodId = getPeriodId(params.invoiceInput.invoiceDate);

  try {
    const res = await runTransaction(db, async (tx) => {
      const periodRef = doc(db, 'fiscalPeriods', periodId);
      const poRef = params.invoiceInput.purchaseOrderId
        ? doc(db, 'inwardPurchaseOrders', params.invoiceInput.purchaseOrderId)
        : null;
      const grnRef = params.invoiceInput.grnId
        ? doc(db, 'goodsReceivedNotes', params.invoiceInput.grnId)
        : null;
      const supRef = doc(db, 'suppliers', params.invoiceInput.supplierId);

      const [periodSnap, poSnap, grnSnap, supSnap] = await Promise.all([
        tx.get(periodRef),
        poRef ? tx.get(poRef) : Promise.resolve(null),
        grnRef ? tx.get(grnRef) : Promise.resolve(null),
        tx.get(supRef),
      ]);

      const livePeriods = mergeLivePeriod(
        params.snapshot.fiscalPeriods,
        periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : null
      );
      const livePo = poSnap?.exists() ? (poSnap.data() as InwardPurchaseOrder) : params.po;
      const liveGrn = grnSnap?.exists() ? (grnSnap.data() as GoodsReceivedNote) : params.grn;

      const delta = orchestrateSupplierInvoiceErpEffects(
        {
          ...params.snapshot,
          fiscalPeriods: livePeriods,
        },
        {
          ...params,
          po: livePo,
          grn: liveGrn,
        }
      );

      tx.set(doc(db, 'supplierInvoices', delta.invoice.id), sanitizeFirestorePayload(delta.invoice));

      if (delta.invoice.status === 'posted' && supSnap.exists()) {
        const liveSup = supSnap.data() as Supplier;
        tx.set(
          supRef,
          sanitizeFirestorePayload({
            ...liveSup,
            totalPurchases: roundMoney((liveSup.totalPurchases || 0) + delta.invoice.grandTotal),
            outstandingPayable: roundMoney((liveSup.outstandingPayable || 0) + delta.invoice.grandTotal),
          }),
          { merge: true }
        );
      }

      const sinvIdemKey = `sinv_${delta.invoice.id}`;
      writeErpDeltaToTransaction(tx, delta, sinvIdemKey);
      writeIdempotencyApplied(tx, sinvIdemKey, 'supplier_invoice', delta.invoice.id);

      return { delta, invoice: delta.invoice };
    });

    return { success: true, data: { invoice: res.invoice }, delta: res.delta };
  } catch (err) {
    return wrapTxError(err, 'supplierInvoices');
  }
}

/**
 * 5. Atomic Supplier Payment + Invoice Allocation + AP Subledger + GL
 */
export async function executeFirestoreAtomicSupplierPayment(params: {
  snapshot: ErpLedgerContextSnapshot;
  txRecord: SupplierTransaction;
  supplier: Supplier;
  existingInvoices: SupplierInvoice[];
  bankAccount?: BankAccount;
  cashTx?: CashTransaction;
  chequeRecord?: ChequeRecord;
}): Promise<
  FirestoreAtomicResult<{
    updatedInvoices: SupplierInvoice[];
    newAllocations: PaymentAllocation[];
  }>
> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const idemKey = `sup_pay_${params.txRecord.id}`;
  const periodId = getPeriodId(params.txRecord.date);
  const openInvIds = params.existingInvoices
    .filter((i) => i.supplierId === params.supplier.id && i.status !== 'voided' && i.status !== 'paid')
    .map((i) => i.id);

  try {
    const res = await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const periodRef = doc(db, 'fiscalPeriods', periodId);
      const supRef = doc(db, 'suppliers', params.supplier.id);
      const bankRef = params.bankAccount ? doc(db, 'bankAccounts', params.bankAccount.id) : null;
      const invRefs = openInvIds.map((id) => doc(db, 'supplierInvoices', id));
      const chqGuardRef =
        params.chequeRecord?.chequeNumber
          ? doc(db, 'syncIdempotencyKeys', `chq_num_${params.chequeRecord.chequeNumber}`)
          : null;

      const [idemSnap, periodSnap, supSnap, bankSnap, invSnaps, chqGuardSnap] = await Promise.all([
        tx.get(idemRef),
        tx.get(periodRef),
        tx.get(supRef),
        bankRef ? tx.get(bankRef) : Promise.resolve(null),
        Promise.all(invRefs.map((r) => tx.get(r))),
        chqGuardRef ? tx.get(chqGuardRef) : Promise.resolve(null),
      ]);

      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        return { duplicate: true, updatedInvoices: params.existingInvoices, newAllocations: [] };
      }
      if (chqGuardSnap?.exists() && chqGuardSnap.data()?.resultDocId !== params.chequeRecord?.id) {
        throw new Error(
          `DUPLICATE_CHEQUE: Cheque #${params.chequeRecord?.chequeNumber} is already recorded.`
        );
      }

      const livePeriods = mergeLivePeriod(
        params.snapshot.fiscalPeriods,
        periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : null
      );
      const liveSup = supSnap.exists() ? (supSnap.data() as Supplier) : params.supplier;
      const liveInvoicesById = new Map<string, SupplierInvoice>(
        params.existingInvoices.map((i) => [i.id, i])
      );
      invSnaps.forEach((s) => {
        if (s.exists()) {
          const d = s.data() as SupplierInvoice;
          liveInvoicesById.set(d.id, d);
        }
      });

      const delta = orchestrateSupplierPaymentErpEffects(
        {
          ...params.snapshot,
          fiscalPeriods: livePeriods,
        },
        {
          txId: params.txRecord.id,
          supplier: liveSup,
          locationId: params.txRecord.locationId || 'loc_main',
          date: params.txRecord.date,
          amount: params.txRecord.amount,
          paymentMethod: params.txRecord.paymentMethod || 'cash',
          referenceNumber: params.txRecord.referenceNumber,
          existingInvoices: Array.from(liveInvoicesById.values()),
        }
      );

      tx.set(doc(db, 'supplierTransactions', params.txRecord.id), sanitizeFirestorePayload(params.txRecord));
      tx.set(
        supRef,
        sanitizeFirestorePayload({
          ...liveSup,
          paidAmount: roundMoney((liveSup.paidAmount || 0) + params.txRecord.amount),
          outstandingPayable: roundMoney(Math.max(0, (liveSup.outstandingPayable || 0) - params.txRecord.amount)),
        }),
        { merge: true }
      );

      for (const inv of delta.updatedInvoices) {
        if (openInvIds.includes(inv.id)) {
          tx.set(doc(db, 'supplierInvoices', inv.id), sanitizeFirestorePayload(inv), { merge: true });
        }
      }
      for (const alloc of delta.newAllocations) {
        tx.set(
          doc(db, 'paymentAllocations', alloc.id),
          sanitizeFirestorePayload({ ...alloc, idempotencyKey: idemKey })
        );
      }
      if (bankRef && params.bankAccount) {
        const liveBank = bankSnap?.exists() ? (bankSnap.data() as BankAccount) : params.bankAccount;
        tx.set(
          bankRef,
          sanitizeFirestorePayload({
            ...liveBank,
            currentBalance: roundMoney((liveBank.currentBalance || 0) - params.txRecord.amount),
          }),
          { merge: true }
        );
      }
      if (params.cashTx) {
        tx.set(doc(db, 'cashTransactions', params.cashTx.id), sanitizeFirestorePayload(params.cashTx));
      }
      if (params.chequeRecord) {
        tx.set(doc(db, 'cheques', params.chequeRecord.id), sanitizeFirestorePayload(params.chequeRecord));
        tx.set(
          doc(db, 'syncIdempotencyKeys', `chq_num_${params.chequeRecord.chequeNumber}`),
          sanitizeFirestorePayload({
            idempotencyKey: `chq_num_${params.chequeRecord.chequeNumber}`,
            operationType: 'cheque_unique',
            status: 'applied',
            resultDocId: params.chequeRecord.id,
            processedAt: new Date().toISOString(),
          })
        );
      }

      writeErpDeltaToTransaction(tx, delta, idemKey);
      writeIdempotencyApplied(tx, idemKey, 'supplier_payment', params.txRecord.id);

      return {
        duplicate: false,
        delta,
        updatedInvoices: delta.updatedInvoices,
        newAllocations: delta.newAllocations,
      };
    });

    return {
      success: true,
      duplicate: res.duplicate,
      data: { updatedInvoices: res.updatedInvoices, newAllocations: res.newAllocations },
      delta: res.delta,
    };
  } catch (err) {
    return wrapTxError(err, `supplierTransactions/${params.txRecord.id}`);
  }
}

/**
 * 6. Atomic Customer Credit Payment (AR Subledger 1100 + Customer + Bank/Cash + Shift + GL JE)
 */
export async function executeFirestoreAtomicCustomerCreditPayment(params: {
  snapshot: ErpLedgerContextSnapshot;
  creditTx: CustomerCreditTransaction;
  customerId: string;
  customerName: string;
  creditAccountFallback?: CustomerCreditAccount;
  locationId: string;
  paymentMode: string;
  bankAccount?: BankAccount;
  cashTx?: CashTransaction;
  activeShift?: PosShift;
  chequeRecord?: ChequeRecord;
}): Promise<FirestoreAtomicResult<{ creditTx: CustomerCreditTransaction }>> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const idemKey = `ar_pay_${params.creditTx.id}`;
  const periodId = getPeriodId(params.creditTx.date);

  try {
    const res = await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const periodRef = doc(db, 'fiscalPeriods', periodId);
      const custRef = doc(db, 'customers', params.customerId);
      const accRef = doc(db, 'customerCreditAccounts', params.customerId);
      const bankRef = params.bankAccount ? doc(db, 'bankAccounts', params.bankAccount.id) : null;
      const shiftRef = params.activeShift ? doc(db, 'posShifts', params.activeShift.id) : null;
      const chqGuardRef =
        params.chequeRecord?.chequeNumber
          ? doc(db, 'syncIdempotencyKeys', `chq_num_${params.chequeRecord.chequeNumber}`)
          : null;

      const [idemSnap, periodSnap, custSnap, accSnap, bankSnap, shiftSnap, chqGuardSnap] = await Promise.all([
        tx.get(idemRef),
        tx.get(periodRef),
        tx.get(custRef),
        tx.get(accRef),
        bankRef ? tx.get(bankRef) : Promise.resolve(null),
        shiftRef ? tx.get(shiftRef) : Promise.resolve(null),
        chqGuardRef ? tx.get(chqGuardRef) : Promise.resolve(null),
      ]);

      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        return { duplicate: true };
      }
      if (chqGuardSnap?.exists() && chqGuardSnap.data()?.resultDocId !== params.chequeRecord?.id) {
        throw new Error(
          `DUPLICATE_CHEQUE: Cheque #${params.chequeRecord?.chequeNumber} is already recorded.`
        );
      }

      const livePeriods = mergeLivePeriod(
        params.snapshot.fiscalPeriods,
        periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : null
      );

      const delta = orchestrateCustomerPaymentErpEffects(
        {
          ...params.snapshot,
          fiscalPeriods: livePeriods,
        },
        {
          txId: params.creditTx.id,
          customerId: params.customerId,
          customerName: params.customerName,
          locationId: params.locationId,
          date: params.creditTx.date,
          amount: params.creditTx.amount,
          paymentMode: params.paymentMode,
          referenceNumber: params.creditTx.receiptNumber,
        }
      );

      const accBase = accSnap.exists()
        ? (accSnap.data() as CustomerCreditAccount)
        : params.creditAccountFallback || null;
      const nextAccBal = accBase
        ? roundMoney(Math.max(0, (accBase.outstandingBalance || 0) - params.creditTx.amount))
        : params.creditTx.balanceAfter;

      tx.set(
        doc(db, 'customerCreditTxs', params.creditTx.id),
        sanitizeFirestorePayload({
          ...params.creditTx,
          ...(nextAccBal !== undefined ? { balanceAfter: nextAccBal } : {}),
        })
      );

      if (custSnap.exists()) {
        const liveCust = custSnap.data() as Customer;
        tx.set(
          custRef,
          sanitizeFirestorePayload({
            ...liveCust,
            outstandingBalance: roundMoney(Math.max(0, (liveCust.outstandingBalance || 0) - params.creditTx.amount)),
          }),
          { merge: true }
        );
      }
      if (accBase) {
        tx.set(
          accRef,
          sanitizeFirestorePayload({
            ...accBase,
            totalPaymentsReceived: roundMoney((accBase.totalPaymentsReceived || 0) + params.creditTx.amount),
            outstandingBalance: nextAccBal,
            lastPaymentDate: params.creditTx.date,
            lastPaymentAmount: params.creditTx.amount,
          }),
          { merge: true }
        );
      }
      if (bankRef && params.bankAccount) {
        const liveBank = bankSnap?.exists() ? (bankSnap.data() as BankAccount) : params.bankAccount;
        tx.set(
          bankRef,
          sanitizeFirestorePayload({
            ...liveBank,
            currentBalance: roundMoney((liveBank.currentBalance || 0) + params.creditTx.amount),
          }),
          { merge: true }
        );
      }
      if (params.cashTx) {
        tx.set(doc(db, 'cashTransactions', params.cashTx.id), sanitizeFirestorePayload(params.cashTx));
      }
      if (shiftRef && params.activeShift) {
        const liveShift = shiftSnap?.exists() ? (shiftSnap.data() as PosShift) : params.activeShift;
        tx.set(
          shiftRef,
          sanitizeFirestorePayload({
            ...liveShift,
            nonSaleCashIn: roundMoney((liveShift.nonSaleCashIn || 0) + params.creditTx.amount),
            expectedCashAtClose: roundMoney((liveShift.expectedCashAtClose || 0) + params.creditTx.amount),
          }),
          { merge: true }
        );
      }
      if (params.chequeRecord) {
        tx.set(doc(db, 'cheques', params.chequeRecord.id), sanitizeFirestorePayload(params.chequeRecord));
        if (chqGuardRef) {
          writeIdempotencyApplied(tx, `chq_num_${params.chequeRecord.chequeNumber}`, 'cheque_unique', params.chequeRecord.id);
        }
      }

      writeErpDeltaToTransaction(tx, delta, idemKey);
      writeIdempotencyApplied(tx, idemKey, 'customer_credit_payment', params.creditTx.id);

      return { duplicate: false, delta };
    });

    return {
      success: true,
      duplicate: res.duplicate,
      data: { creditTx: params.creditTx },
      delta: res.delta,
    };
  } catch (err) {
    return wrapTxError(err, `customerCreditTxs/${params.creditTx.id}`);
  }
}

/**
 * 7a. Atomic Inter-Branch Stock Transfer Dispatch (Origin deduct -> In-Transit increment -> GL DR 1210 / CR 1200)
 */
export async function executeFirestoreAtomicTransferDispatch(params: {
  snapshot: ErpLedgerContextSnapshot;
  stn: StockTransferNote;
  policy?: ErpExecutionPolicy;
  collectionName?: 'stockTransferNotes' | 'stockTransfers';
}): Promise<FirestoreAtomicResult<{ updatedStn: StockTransferNote }>> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const { stn } = params;
  const colName = params.collectionName || 'stockTransferNotes';
  const fromLoc = stn.fromLocationId || stn.sourceLocationId || '';
  const idemKey = `stn_dispatch_${stn.id}`;
  const periodId = getPeriodId(stn.dispatchDate || stn.date);

  try {
    const res = await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const stnRef = doc(db, colName, stn.id);
      const periodRef = doc(db, 'fiscalPeriods', periodId);
      const fabIds = Array.from(new Set((stn.items || []).map((i) => i.fabricId).filter(Boolean)));
      const balIds = fabIds.map((id) =>
        makeStockBalanceId(id, 'base', getDefaultWarehouseId(fromLoc, 'showroom'))
      );

      const [idemSnap, stnSnap, periodSnap, fabSnaps, balSnaps] = await Promise.all([
        tx.get(idemRef),
        tx.get(stnRef),
        tx.get(periodRef),
        Promise.all(fabIds.map((id) => tx.get(doc(db, 'fabrics', id)))),
        Promise.all(balIds.map((id) => tx.get(doc(db, 'stockBalances', id)))),
      ]);

      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        return { duplicate: true, updatedStn: stn };
      }

      const liveStn: StockTransferNote = stnSnap.exists()
        ? { ...(stnSnap.data() as StockTransferNote), ...stn, inTransitDispatched: Boolean((stnSnap.data() as any)?.inTransitDispatched) }
        : stn;
      const livePeriods = mergeLivePeriod(
        params.snapshot.fiscalPeriods,
        periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : null
      );
      const liveFabrics = mergeLiveFabrics(
        params.snapshot.fabrics,
        fabSnaps.map((s) => (s.exists() ? (s.data() as FabricItem) : null))
      );
      const liveBalances = mergeLiveBalances(
        params.snapshot.stockBalances,
        balSnaps.map((s) => (s.exists() ? (s.data() as StockBalance) : null))
      );

      const delta = orchestrateTransferDispatchErpEffects(
        {
          ...params.snapshot,
          fiscalPeriods: livePeriods,
          fabrics: liveFabrics,
          stockBalances: liveBalances,
        },
        liveStn,
        params.policy || {}
      );

      tx.set(stnRef, sanitizeFirestorePayload(delta.updatedStn), { merge: true });
      for (const fabId of fabIds) {
        const baseFab = liveFabrics.find((f) => f.id === fabId);
        if (baseFab) {
          tx.set(
            doc(db, 'fabrics', fabId),
            sanitizeFirestorePayload(applyDeltaToFabricDoc(baseFab, delta.newBalances)),
            { merge: true }
          );
        }
      }

      writeErpDeltaToTransaction(tx, delta, idemKey);
      writeIdempotencyApplied(tx, idemKey, 'stock_transfer', stn.id);

      return { duplicate: false, delta, updatedStn: delta.updatedStn };
    });

    return {
      success: true,
      duplicate: res.duplicate,
      data: { updatedStn: res.updatedStn },
      delta: res.delta,
    };
  } catch (err) {
    return wrapTxError(err, `${colName}/${stn.id}`);
  }
}

/**
 * 7b. Atomic Inter-Branch Stock Transfer Receipt (Origin In-Transit clear + Destination Stock-In + Exact AVCO & Shortage Loss + GL)
 */
export async function executeFirestoreAtomicTransferReceipt(params: {
  snapshot: ErpLedgerContextSnapshot;
  stn: StockTransferNote;
  verifiedItems?: { fabricId: string; metersReceived: number }[];
  collectionName?: 'stockTransferNotes' | 'stockTransfers';
}): Promise<FirestoreAtomicResult<{ updatedStn: StockTransferNote }>> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const { stn } = params;
  const colName = params.collectionName || 'stockTransferNotes';
  const fromLoc = stn.fromLocationId || stn.sourceLocationId || '';
  const toLoc = stn.toLocationId || stn.destinationLocationId || '';
  const idemKey = `stn_receive_${stn.id}`;
  const periodId = getPeriodId();

  try {
    const res = await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const stnRef = doc(db, colName, stn.id);
      const periodRef = doc(db, 'fiscalPeriods', periodId);
      const fabIds = Array.from(new Set((stn.items || []).map((i) => i.fabricId).filter(Boolean)));
      const outBalIds = fabIds.map((id) =>
        makeStockBalanceId(id, 'base', getDefaultWarehouseId(fromLoc, 'showroom'))
      );
      const inBalIds = fabIds.map((id) =>
        makeStockBalanceId(id, 'base', getDefaultWarehouseId(toLoc, 'showroom'))
      );

      const [idemSnap, stnSnap, periodSnap, fabSnaps, outBalSnaps, inBalSnaps] = await Promise.all([
        tx.get(idemRef),
        tx.get(stnRef),
        tx.get(periodRef),
        Promise.all(fabIds.map((id) => tx.get(doc(db, 'fabrics', id)))),
        Promise.all(outBalIds.map((id) => tx.get(doc(db, 'stockBalances', id)))),
        Promise.all(inBalIds.map((id) => tx.get(doc(db, 'stockBalances', id)))),
      ]);

      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        return { duplicate: true, updatedStn: stn };
      }

      const liveStn: StockTransferNote = stnSnap.exists()
        ? { ...(stnSnap.data() as StockTransferNote) }
        : stn;
      const livePeriods = mergeLivePeriod(
        params.snapshot.fiscalPeriods,
        periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : null
      );
      const liveFabrics = mergeLiveFabrics(
        params.snapshot.fabrics,
        fabSnaps.map((s) => (s.exists() ? (s.data() as FabricItem) : null))
      );
      const liveBalances = mergeLiveBalances(
        params.snapshot.stockBalances,
        [...outBalSnaps, ...inBalSnaps].map((s) => (s.exists() ? (s.data() as StockBalance) : null))
      );

      const delta = orchestrateTransferReceiptErpEffects(
        {
          ...params.snapshot,
          fiscalPeriods: livePeriods,
          fabrics: liveFabrics,
          stockBalances: liveBalances,
        },
        liveStn,
        params.verifiedItems
      );

      const mergedStn: StockTransferNote = {
        ...stn,
        ...delta.updatedStn,
      };
      tx.set(stnRef, sanitizeFirestorePayload(mergedStn), { merge: true });
      for (const fabId of fabIds) {
        const baseFab = liveFabrics.find((f) => f.id === fabId);
        if (baseFab) {
          tx.set(
            doc(db, 'fabrics', fabId),
            sanitizeFirestorePayload(applyDeltaToFabricDoc(baseFab, delta.newBalances)),
            { merge: true }
          );
        }
      }

      writeErpDeltaToTransaction(tx, delta, idemKey);
      writeIdempotencyApplied(tx, idemKey, 'stock_transfer', stn.id);

      return { duplicate: false, delta, updatedStn: mergedStn };
    });

    return {
      success: true,
      duplicate: res.duplicate,
      data: { updatedStn: res.updatedStn },
      delta: res.delta,
    };
  } catch (err) {
    return wrapTxError(err, `${colName}/${stn.id}`);
  }
}

/**
 * 8. Atomic Tailoring Order & Fabric Material Consumption
 */
export async function executeFirestoreAtomicTailoringOrder(params: {
  snapshot: ErpLedgerContextSnapshot;
  order: TailoringOrder;
  policy?: ErpExecutionPolicy;
}): Promise<FirestoreAtomicResult<{ updatedOrder: TailoringOrder }>> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const { order } = params;
  const idemKey = `tlr_${order.id}`;
  const periodId = getPeriodId(order.bookingDate);

  try {
    const res = await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const periodRef = doc(db, 'fiscalPeriods', periodId);
      const fabRef = order.linkedFabricId ? doc(db, 'fabrics', order.linkedFabricId) : null;
      const balRef = order.linkedFabricId
        ? doc(
            db,
            'stockBalances',
            makeStockBalanceId(
              order.linkedFabricId,
              'base',
              getDefaultWarehouseId(order.locationId, 'showroom')
            )
          )
        : null;

      const [idemSnap, periodSnap, fabSnap, balSnap] = await Promise.all([
        tx.get(idemRef),
        tx.get(periodRef),
        fabRef ? tx.get(fabRef) : Promise.resolve(null),
        balRef ? tx.get(balRef) : Promise.resolve(null),
      ]);

      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        return { duplicate: true, updatedOrder: order };
      }

      const livePeriods = mergeLivePeriod(
        params.snapshot.fiscalPeriods,
        periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : null
      );
      const liveFabrics = mergeLiveFabrics(
        params.snapshot.fabrics,
        fabSnap?.exists() ? [fabSnap.data() as FabricItem] : []
      );
      const liveBalances = mergeLiveBalances(
        params.snapshot.stockBalances,
        balSnap?.exists() ? [balSnap.data() as StockBalance] : []
      );

      const delta = orchestrateTailoringConsumptionErpEffects(
        {
          ...params.snapshot,
          fiscalPeriods: livePeriods,
          fabrics: liveFabrics,
          stockBalances: liveBalances,
        },
        order,
        params.policy || {}
      );

      tx.set(doc(db, 'tailoringOrders', order.id), sanitizeFirestorePayload(delta.updatedOrder));

      if (order.linkedFabricId && fabRef) {
        const baseFab = liveFabrics.find((f) => f.id === order.linkedFabricId);
        if (baseFab) {
          tx.set(
            fabRef,
            sanitizeFirestorePayload(applyDeltaToFabricDoc(baseFab, delta.newBalances)),
            { merge: true }
          );
        }
      }

      writeErpDeltaToTransaction(tx, delta, idemKey);
      writeIdempotencyApplied(tx, idemKey, 'tailoring_consume', order.id);

      return { duplicate: false, delta, updatedOrder: delta.updatedOrder };
    });

    return {
      success: true,
      duplicate: res.duplicate,
      data: { updatedOrder: res.updatedOrder },
      delta: res.delta,
    };
  } catch (err) {
    return wrapTxError(err, `tailoringOrders/${order.id}`);
  }
}

/**
 * 9. Atomic Manual Stock Adjustment / Damage / Wastage
 */
export async function executeFirestoreAtomicStockAdjustment(params: {
  snapshot: ErpLedgerContextSnapshot;
  fabricId: string;
  variantId?: string;
  branchId: string;
  warehouseLocationId?: string;
  deltaQty: number;
  unitCost?: number;
  movementType: StockMovementType;
  reason: string;
  allowNegativeStock?: boolean;
  idempotencyKey?: string;
}): Promise<FirestoreAtomicResult> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const whId = params.warehouseLocationId || getDefaultWarehouseId(params.branchId, 'showroom');
  const variantId = params.variantId || 'base';
  const balId = makeStockBalanceId(params.fabricId, variantId, whId);
  const idemKey = params.idempotencyKey || `adj_${params.fabricId}_${variantId}_${Date.now()}`;
  const periodId = getPeriodId();

  try {
    const res = await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const periodRef = doc(db, 'fiscalPeriods', periodId);
      const fabRef = doc(db, 'fabrics', params.fabricId);
      const balRef = doc(db, 'stockBalances', balId);

      const [idemSnap, periodSnap, fabSnap, balSnap] = await Promise.all([
        tx.get(idemRef),
        tx.get(periodRef),
        tx.get(fabRef),
        tx.get(balRef),
      ]);

      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        return { duplicate: true };
      }

      const livePeriods = mergeLivePeriod(
        params.snapshot.fiscalPeriods,
        periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : null
      );
      const liveFabrics = mergeLiveFabrics(
        params.snapshot.fabrics,
        fabSnap.exists() ? [fabSnap.data() as FabricItem] : []
      );
      const liveBalances = mergeLiveBalances(
        params.snapshot.stockBalances,
        balSnap.exists() ? [balSnap.data() as StockBalance] : []
      );

      const delta = orchestrateManualStockAdjustmentErpEffects(
        {
          ...params.snapshot,
          fiscalPeriods: livePeriods,
          fabrics: liveFabrics,
          stockBalances: liveBalances,
        },
        params
      );

      const baseFab = liveFabrics.find((f) => f.id === params.fabricId);
      if (baseFab) {
        tx.set(
          fabRef,
          sanitizeFirestorePayload(applyDeltaToFabricDoc(baseFab, delta.newBalances)),
          { merge: true }
        );
      }

      writeErpDeltaToTransaction(tx, delta, idemKey);
      writeIdempotencyApplied(tx, idemKey, 'stock_adjustment', delta.newMovements[0]?.id || balId);

      return { duplicate: false, delta };
    });

    return { success: true, duplicate: res.duplicate, delta: res.delta };
  } catch (err) {
    return wrapTxError(err, `stockBalances/${balId}`);
  }
}

/**
 * 10. Atomic Cash Expense / Petty Cash Out
 */
export async function executeFirestoreAtomicCashExpense(params: {
  snapshot: ErpLedgerContextSnapshot;
  cashTx: CashTransaction;
  activeShift?: PosShift;
  bankAccount?: BankAccount;
}): Promise<FirestoreAtomicResult> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const idemKey = `cash_tx_${params.cashTx.id}`;
  const periodId = getPeriodId(params.cashTx.date);

  try {
    const res = await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const periodRef = doc(db, 'fiscalPeriods', periodId);
      const shiftRef = params.activeShift ? doc(db, 'posShifts', params.activeShift.id) : null;
      const bankRef = params.bankAccount ? doc(db, 'bankAccounts', params.bankAccount.id) : null;

      const [idemSnap, periodSnap, shiftSnap, bankSnap] = await Promise.all([
        tx.get(idemRef),
        tx.get(periodRef),
        shiftRef ? tx.get(shiftRef) : Promise.resolve(null),
        bankRef ? tx.get(bankRef) : Promise.resolve(null),
      ]);

      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        return { duplicate: true };
      }

      const livePeriods = mergeLivePeriod(
        params.snapshot.fiscalPeriods,
        periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : null
      );

      const delta = orchestrateCashExpenseErpEffects(
        {
          ...params.snapshot,
          fiscalPeriods: livePeriods,
        },
        params.cashTx
      );

      tx.set(doc(db, 'cashTransactions', params.cashTx.id), sanitizeFirestorePayload(params.cashTx));

      if (shiftRef && params.activeShift && params.cashTx.fromType !== 'bank') {
        const liveShift = shiftSnap?.exists() ? (shiftSnap.data() as PosShift) : params.activeShift;
        const deltaAmt = params.cashTx.type === 'cash_out' ? -params.cashTx.amount : params.cashTx.amount;
        tx.set(
          shiftRef,
          sanitizeFirestorePayload({
            ...liveShift,
            cashExpenses:
              params.cashTx.type === 'cash_out'
                ? roundMoney((liveShift.cashExpenses || 0) + params.cashTx.amount)
                : liveShift.cashExpenses,
            nonSaleCashIn:
              params.cashTx.type === 'cash_in'
                ? roundMoney((liveShift.nonSaleCashIn || 0) + params.cashTx.amount)
                : liveShift.nonSaleCashIn,
            expectedCashAtClose: roundMoney((liveShift.expectedCashAtClose || 0) + deltaAmt),
          }),
          { merge: true }
        );
      }

      if (bankRef && params.bankAccount) {
        const liveBank = bankSnap?.exists() ? (bankSnap.data() as BankAccount) : params.bankAccount;
        const bDelta = params.cashTx.type === 'cash_out' ? -params.cashTx.amount : params.cashTx.amount;
        tx.set(
          bankRef,
          sanitizeFirestorePayload({
            ...liveBank,
            currentBalance: roundMoney((liveBank.currentBalance || 0) + bDelta),
          }),
          { merge: true }
        );
      }

      writeErpDeltaToTransaction(tx, delta, idemKey);
      writeIdempotencyApplied(tx, idemKey, 'cash_transaction', params.cashTx.id);

      return { duplicate: false, delta };
    });

    return { success: true, duplicate: res.duplicate, delta: res.delta };
  } catch (err) {
    return wrapTxError(err, `cashTransactions/${params.cashTx.id}`);
  }
}

/**
 * 11. Atomic Cheque Status Transition (Cleared / Bounced) + Bank/AR/AP Subledgers + GL
 */
export async function executeFirestoreAtomicChequeStatus(params: {
  snapshot: ErpLedgerContextSnapshot;
  cheque: ChequeRecord;
  newStatus: ChequeRecord['status'];
  updatedCheque: ChequeRecord;
  bankAccount?: BankAccount;
}): Promise<FirestoreAtomicResult> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const idemKey = `cheque_${params.cheque.id}_${params.newStatus}`;
  const periodId = getPeriodId();

  try {
    const res = await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const periodRef = doc(db, 'fiscalPeriods', periodId);
      const chqRef = doc(db, 'cheques', params.cheque.id);
      const bankRef = params.bankAccount ? doc(db, 'bankAccounts', params.bankAccount.id) : null;
      const partyCustRef =
        params.newStatus === 'bounced' && params.cheque.type === 'received' && params.cheque.partyId
          ? doc(db, 'customers', params.cheque.partyId)
          : null;
      const partyCreditAccRef =
        params.newStatus === 'bounced' && params.cheque.type === 'received' && params.cheque.partyId
          ? doc(db, 'customerCreditAccounts', params.cheque.partyId)
          : null;
      const partySupRef =
        params.newStatus === 'bounced' && params.cheque.type === 'issued' && params.cheque.partyId
          ? doc(db, 'suppliers', params.cheque.partyId)
          : null;

      const [idemSnap, periodSnap, chqSnap, bankSnap, custSnap, accSnap, supSnap] = await Promise.all([
        tx.get(idemRef),
        tx.get(periodRef),
        tx.get(chqRef),
        bankRef ? tx.get(bankRef) : Promise.resolve(null),
        partyCustRef ? tx.get(partyCustRef) : Promise.resolve(null),
        partyCreditAccRef ? tx.get(partyCreditAccRef) : Promise.resolve(null),
        partySupRef ? tx.get(partySupRef) : Promise.resolve(null),
      ]);

      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        return { duplicate: true };
      }

      const liveChq = chqSnap.exists() ? (chqSnap.data() as ChequeRecord) : params.cheque;
      if (liveChq.status === 'cleared' || liveChq.status === 'bounced') {
        throw new Error(`Cheque #${liveChq.chequeNumber} is already finalized as "${liveChq.status}".`);
      }

      const livePeriods = mergeLivePeriod(
        params.snapshot.fiscalPeriods,
        periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : null
      );

      const delta = orchestrateChequeStatusErpEffects(
        {
          ...params.snapshot,
          fiscalPeriods: livePeriods,
        },
        liveChq,
        params.newStatus
      );

      tx.set(chqRef, sanitizeFirestorePayload(params.updatedCheque), { merge: true });

      const amt = roundMoney(liveChq.amount || 0);
      if (params.newStatus === 'cleared' && bankRef && params.bankAccount) {
        const liveBank = bankSnap?.exists() ? (bankSnap.data() as BankAccount) : params.bankAccount;
        const bDelta = liveChq.type === 'received' ? amt : -amt;
        tx.set(
          bankRef,
          sanitizeFirestorePayload({
            ...liveBank,
            currentBalance: roundMoney((liveBank.currentBalance || 0) + bDelta),
          }),
          { merge: true }
        );
      }

      if (params.newStatus === 'bounced') {
        if (partyCustRef && custSnap?.exists()) {
          const liveCust = custSnap.data() as Customer;
          tx.set(
            partyCustRef,
            sanitizeFirestorePayload({
              ...liveCust,
              outstandingBalance: roundMoney((liveCust.outstandingBalance || 0) + amt),
            }),
            { merge: true }
          );
        }
        if (partyCreditAccRef && accSnap?.exists()) {
          const liveAcc = accSnap.data() as CustomerCreditAccount;
          tx.set(
            partyCreditAccRef,
            sanitizeFirestorePayload({
              ...liveAcc,
              outstandingBalance: roundMoney((liveAcc.outstandingBalance || 0) + amt),
            }),
            { merge: true }
          );
        }
        if (partySupRef && supSnap?.exists()) {
          const liveSup = supSnap.data() as Supplier;
          tx.set(
            partySupRef,
            sanitizeFirestorePayload({
              ...liveSup,
              outstandingPayable: roundMoney((liveSup.outstandingPayable || 0) + amt),
            }),
            { merge: true }
          );
        }
      }

      writeErpDeltaToTransaction(tx, delta, idemKey);
      writeIdempotencyApplied(tx, idemKey, 'cheque_status', params.cheque.id);

      return { duplicate: false, delta };
    });

    return { success: true, duplicate: res.duplicate, delta: res.delta };
  } catch (err) {
    return wrapTxError(err, `cheques/${params.cheque.id}`);
  }
}

/**
 * 12. Atomic Fiscal Period Close (Closing JE into Retained Earnings 3100 + Lock Period)
 */
export async function executeFirestoreAtomicPeriodClose(params: {
  coa: ChartOfAccount[];
  fiscalPeriod: FiscalPeriod;
  entries: JournalEntry[];
  lines: JournalLine[];
  locationId: string;
  closedBy: string;
  actorId: string;
}): Promise<FirestoreAtomicResult<{ closedPeriod: FiscalPeriod; closingEntry?: JournalEntry; closingLines: JournalLine[] }>> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const idemKey = `period_close_${params.fiscalPeriod.id}`;

  try {
    const res = await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const periodRef = doc(db, 'fiscalPeriods', params.fiscalPeriod.id);

      const [idemSnap, periodSnap] = await Promise.all([tx.get(idemRef), tx.get(periodRef)]);
      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        return {
          duplicate: true,
          closedPeriod: periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : params.fiscalPeriod,
          closingLines: [] as JournalLine[],
        };
      }

      const livePeriod = periodSnap.exists()
        ? (periodSnap.data() as FiscalPeriod)
        : params.fiscalPeriod;
      if (livePeriod.status === 'closed') {
        throw new Error(`Fiscal period "${livePeriod.name}" is already closed.`);
      }

      const closeDraft = buildPeriodClosingJournalInput({
        coa: params.coa,
        entries: params.entries,
        lines: params.lines,
        fiscalPeriod: livePeriod,
        locationId: params.locationId,
        closedBy: params.closedBy,
      });

      let closingEntry: JournalEntry | undefined;
      let closingLines: JournalLine[] = [];
      if (closeDraft.journalInput) {
        const posted = postGlBundleOrThrow(
          {
            coa: params.coa,
            fiscalPeriods: [livePeriod],
            journalEntries: params.entries,
            stockBalances: [],
            stockMovements: [],
            fabrics: [],
            actorId: params.actorId,
            actorName: params.closedBy,
            actorRole: 'accountant',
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
        closedBy: params.closedBy,
        ...(closingEntry ? { closingJournalEntryId: closingEntry.id } : {}),
      };

      tx.set(periodRef, sanitizeFirestorePayload(closedPeriod), { merge: true });
      if (closingEntry) {
        tx.set(
          doc(db, 'journalEntries', closingEntry.id),
          sanitizeFirestorePayload({ ...closingEntry, idempotencyKey: idemKey })
        );
        for (const jl of closingLines) {
          tx.set(
            doc(db, 'journalLines', jl.id),
            sanitizeFirestorePayload({ ...jl, idempotencyKey: idemKey })
          );
        }
      }

      const audit: AuditEvent = {
        id: `aud_pclose_${livePeriod.id}`,
        timestamp: new Date().toISOString(),
        actorId: params.actorId,
        actorName: params.closedBy,
        actorRole: 'accountant',
        branchId: params.locationId,
        action: 'FISCAL_PERIOD_CLOSED',
        targetEntity: 'fiscalPeriods',
        targetId: livePeriod.id,
        newValue: {
          code: livePeriod.code,
          netProfitClosed: closeDraft.netProfitClosed,
          closingJournalEntryId: closingEntry?.id,
        },
        referenceTxId: livePeriod.code,
        immutable: true,
        idempotencyKey: idemKey,
      };
      tx.set(doc(db, 'auditEvents', audit.id), sanitizeFirestorePayload(audit));
      writeIdempotencyApplied(tx, idemKey, 'period_close', livePeriod.id);

      const delta: ErpMutationDelta = {
        newBalances: [],
        newMovements: [],
        newCostSnapshots: [],
        newJournalEntries: closingEntry ? [{ ...closingEntry, idempotencyKey: idemKey }] : [],
        newJournalLines: closingLines.map((jl) => ({ ...jl, idempotencyKey: idemKey })),
        newAuditEvents: [audit],
      };

      return { duplicate: false, closedPeriod, closingEntry, closingLines, delta };
    });

    return {
      success: true,
      duplicate: res.duplicate,
      data: {
        closedPeriod: res.closedPeriod,
        closingEntry: res.closingEntry,
        closingLines: res.closingLines,
      },
      delta: res.delta,
    };
  } catch (err) {
    return wrapTxError(err, `fiscalPeriods/${params.fiscalPeriod.id}`);
  }
}

/**
 * 13. Atomic Manual Journal Entry Post (Double-Entry JE + Lines + Audit Event + Idempotency Lock)
 */
export async function executeFirestoreAtomicManualJournal(params: {
  snapshot: ErpLedgerContextSnapshot;
  input: CreatePostedJournalInput;
}): Promise<FirestoreAtomicResult<{ entry: JournalEntry; lines: JournalLine[] }>> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const idemKey = params.input.idempotencyKey || `man_je_${Date.now()}`;
  const periodId = getPeriodId(params.input.postingDate);

  try {
    const res = await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const periodRef = doc(db, 'fiscalPeriods', periodId);
      const [idemSnap, periodSnap] = await Promise.all([tx.get(idemRef), tx.get(periodRef)]);

      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        return { duplicate: true, entry: undefined as JournalEntry | undefined, lines: [] as JournalLine[] };
      }

      const livePeriods = mergeLivePeriod(
        params.snapshot.fiscalPeriods,
        periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : null
      );

      const posted = postGlBundleOrThrow(
        {
          ...params.snapshot,
          fiscalPeriods: livePeriods,
        },
        { ...params.input, idempotencyKey: idemKey }
      );

      const audit = buildImmutableAuditEvent({
        actorId: params.snapshot.actorId,
        actorName: params.snapshot.actorName,
        actorRole: params.snapshot.actorRole,
        branchId: params.input.locationId,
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

      writeErpDeltaToTransaction(tx, delta, idemKey);
      writeIdempotencyApplied(tx, idemKey, 'manual_journal', posted.entry.id);

      return { duplicate: false, entry: posted.entry, lines: posted.lines, delta };
    });

    return {
      success: true,
      duplicate: res.duplicate,
      data: res.entry ? { entry: res.entry, lines: res.lines } : undefined,
      delta: res.delta,
    };
  } catch (err) {
    return wrapTxError(err, `journalEntries/${idemKey}`);
  }
}

/**
 * 13. Atomic Sale Void (Inventory Restock + Exact Reversing GL + AR Reversal + Audit Event)
 */
export async function executeFirestoreAtomicSaleVoid(params: {
  snapshot: ErpLedgerContextSnapshot;
  sale: SaleTransaction;
  reason: string;
  policy?: ErpExecutionPolicy;
}): Promise<FirestoreAtomicResult<{ voidedSale: SaleTransaction }>> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const { sale, reason } = params;
  const idemKey = `void_sale_${sale.id}`;
  const periodId = getPeriodId();

  try {
    const res = await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const periodRef = doc(db, 'fiscalPeriods', periodId);
      const saleRef = doc(db, 'sales', sale.id);

      const normLines = (sale.items || []).map(normalizeSaleLineItem);
      const uniqueFabIds = Array.from(
        new Set(normLines.map((l) => l.fabricId).filter(Boolean))
      );
      const balIds = Array.from(
        new Set(
          normLines
            .filter((l) => l.fabricId)
            .map((l) =>
              makeStockBalanceId(
                l.fabricId,
                l.variantId || 'base',
                getDefaultWarehouseId(sale.locationId, l.isReturn ? 'returns' : 'showroom')
              )
            )
        )
      );
      const custRef = sale.customerId ? doc(db, 'customers', sale.customerId) : null;
      const creditAccRef = sale.customerId ? doc(db, 'customerCreditAccounts', sale.customerId) : null;
      const shiftRef = sale.shiftId ? doc(db, 'posShifts', sale.shiftId) : null;

      const [idemSnap, periodSnap, saleSnap, fabSnaps, balSnaps, custSnap, accSnap, shiftSnap] =
        await Promise.all([
          tx.get(idemRef),
          tx.get(periodRef),
          tx.get(saleRef),
          Promise.all(uniqueFabIds.map((id) => tx.get(doc(db, 'fabrics', id)))),
          Promise.all(balIds.map((id) => tx.get(doc(db, 'stockBalances', id)))),
          custRef ? tx.get(custRef) : Promise.resolve(null),
          creditAccRef ? tx.get(creditAccRef) : Promise.resolve(null),
          shiftRef ? tx.get(shiftRef) : Promise.resolve(null),
        ]);

      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        const liveSale = saleSnap.exists() ? (saleSnap.data() as SaleTransaction) : sale;
        return { duplicate: true, voidedSale: liveSale };
      }

      const liveSale = saleSnap.exists() ? (saleSnap.data() as SaleTransaction) : sale;
      const livePeriods = mergeLivePeriod(
        params.snapshot.fiscalPeriods,
        periodSnap.exists() ? (periodSnap.data() as FiscalPeriod) : null
      );
      const liveFabrics = mergeLiveFabrics(
        params.snapshot.fabrics,
        fabSnaps.map((s) => (s.exists() ? (s.data() as FabricItem) : null))
      );
      const liveBalances = mergeLiveBalances(
        params.snapshot.stockBalances,
        balSnaps.map((s) => (s.exists() ? (s.data() as StockBalance) : null))
      );

      const delta = orchestrateSaleVoidErpEffects(
        {
          ...params.snapshot,
          fiscalPeriods: livePeriods,
          fabrics: liveFabrics,
          stockBalances: liveBalances,
        },
        liveSale,
        reason,
        params.policy || {}
      );

      tx.set(saleRef, sanitizeFirestorePayload(delta.voidedSale), { merge: true });

      for (const fabId of uniqueFabIds) {
        const baseFab = liveFabrics.find((f) => f.id === fabId);
        if (baseFab) {
          tx.set(
            doc(db, 'fabrics', fabId),
            sanitizeFirestorePayload(applyDeltaToFabricDoc(baseFab, delta.newBalances)),
            { merge: true }
          );
        }
      }

      const creditAmt = roundMoney(liveSale.payments?.creditHandExchange || 0);
      if (creditAmt > 0) {
        if (custRef && custSnap?.exists()) {
          const liveCust = custSnap.data() as Customer;
          tx.set(
            custRef,
            sanitizeFirestorePayload({
              ...liveCust,
              outstandingBalance: roundMoney(
                Math.max(0, (liveCust.outstandingBalance || 0) - creditAmt)
              ),
            }),
            { merge: true }
          );
        }
        if (creditAccRef && accSnap?.exists()) {
          const liveAcc = accSnap.data() as CustomerCreditAccount;
          tx.set(
            creditAccRef,
            sanitizeFirestorePayload({
              ...liveAcc,
              outstandingBalance: roundMoney(
                Math.max(0, (liveAcc.outstandingBalance || 0) - creditAmt)
              ),
            }),
            { merge: true }
          );
        }
      }

      const cashNet = roundMoney(
        Math.max(0, (liveSale.payments?.cash || 0) - (liveSale.balanceGiven || 0))
      );
      if (cashNet > 0 && shiftRef && shiftSnap?.exists()) {
        const liveShift = shiftSnap.data() as PosShift;
        tx.set(
          shiftRef,
          sanitizeFirestorePayload({
            ...liveShift,
            cashRefunds: roundMoney((liveShift.cashRefunds || 0) + cashNet),
            expectedCashAtClose: roundMoney((liveShift.expectedCashAtClose || 0) - cashNet),
          }),
          { merge: true }
        );
      }

      writeErpDeltaToTransaction(tx, delta, idemKey);
      writeIdempotencyApplied(tx, idemKey, 'sale_void', liveSale.id);

      return { duplicate: false, delta, voidedSale: delta.voidedSale };
    });

    return {
      success: true,
      duplicate: res.duplicate,
      data: { voidedSale: res.voidedSale },
      delta: res.delta,
    };
  } catch (err) {
    return wrapTxError(err, `sales/${sale.id}`);
  }
}

/**
 * 13. Atomic Immutable Audit Event Write (requires syncIdempotencyKeys lock under hardened rules)
 */
export async function executeFirestoreAtomicAuditEvent(
  auditEvent: AuditEvent
): Promise<FirestoreAtomicResult<{ auditEvent: AuditEvent }>> {
  if (!isFirestoreActive()) {
    recordBlockedCrossDatabaseAttempt('firestore');
    return { success: false, error: 'Firestore is not the active database provider.' };
  }
  await ensureAuthReady();
  await waitForTerminalSessionReady();

  const idemKey = `aud_${auditEvent.id}`;
  try {
    await runTransaction(db, async (tx) => {
      const idemRef = doc(db, 'syncIdempotencyKeys', idemKey);
      const idemSnap = await tx.get(idemRef);
      if (idemSnap.exists() && idemSnap.data()?.status === 'applied') {
        return;
      }
      tx.set(
        doc(db, 'auditEvents', auditEvent.id),
        sanitizeFirestorePayload({ ...auditEvent, idempotencyKey: idemKey })
      );
      writeIdempotencyApplied(tx, idemKey, 'audit_event', auditEvent.id);
    });
    return { success: true, data: { auditEvent } };
  } catch (err) {
    return wrapTxError(err, `auditEvents/${auditEvent.id}`);
  }
}

