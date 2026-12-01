import {
  AuditEvent,
  CashTransaction,
  ChartOfAccount,
  ChequeRecord,
  FabricItem,
  FiscalPeriod,
  GoodsReceivedNote,
  InventoryCostSnapshot,
  JournalEntry,
  JournalLine,
  PaymentAllocation,
  ReturnExchangeRecord,
  SaleTransaction,
  StockBalance,
  StockMovement,
  StockMovementType,
  StockTransferNote,
  SupplierInvoice,
  TailoringOrder,
} from '../types';
import {
  applyStockMovement,
  makeStockBalanceId,
  RecordStockMovementInput,
} from './stockLedgerEngine';
import { getDefaultWarehouseId } from './warehouseEngine';
import {
  buildCashExpenseJournalInput,
  buildCustomerPaymentJournalInput,
  buildGrnJournalInput,
  buildPosSaleJournalInput,
  buildReturnJournalInput,
  buildSaleVoidJournalInput,
  buildStockTransferDispatchJournalInput,
  buildStockTransferReceiptJournalInput,
  buildSupplierInvoiceJournalInput,
  buildSupplierPaymentJournalInput,
  buildTailoringConsumptionJournalInput,
  CreatePostedJournalInput,
  postBalancedJournalEntry,
} from './accountingEngine';
import {
  normalizeGrnLineItem,
  normalizeSaleLineItem,
  normalizeTailoringOrderConsumption,
  normalizeTransferLineItem,
} from './canonicalContracts';
import { buildImmutableAuditEvent } from './auditEngine';
import { evaluateThreeWayMatch, allocatePaymentAcrossSupplierInvoices } from './purchasingEngine';
import { InwardPurchaseOrder, Supplier } from '../types';

export interface ErpLedgerContextSnapshot {
  coa: ChartOfAccount[];
  fiscalPeriods: FiscalPeriod[];
  journalEntries: JournalEntry[];
  stockBalances: StockBalance[];
  stockMovements: StockMovement[];
  fabrics: FabricItem[];
  actorId: string;
  actorName: string;
  actorRole: string;
}

export interface ErpMutationDelta {
  newBalances: StockBalance[];
  newMovements: StockMovement[];
  newCostSnapshots: InventoryCostSnapshot[];
  newJournalEntries: JournalEntry[];
  newJournalLines: JournalLine[];
  newAuditEvents: AuditEvent[];
}

function mergeBalanceIntoWorkingList(list: StockBalance[], updated: StockBalance): StockBalance[] {
  const idx = list.findIndex((b) => b.id === updated.id);
  if (idx >= 0) {
    const next = [...list];
    next[idx] = updated;
    return next;
  }
  return [...list, updated];
}

/**
 * Seeds a StockBalance row ONLY when explicit migration seeding (`allowMigrationSeed: true`)
 * is enabled during initial ERP cutover.
 */
function ensureSeededBalance(
  balances: StockBalance[],
  fabrics: FabricItem[],
  fabricId: string,
  variantId: string,
  branchId: string,
  warehouseLocationId: string,
  allowMigrationSeed: boolean
): StockBalance[] {
  const id = makeStockBalanceId(fabricId, variantId, warehouseLocationId);
  if (balances.some((b) => b.id === id)) return balances;
  if (!allowMigrationSeed) return balances;

  const fab = fabrics.find((f) => f.id === fabricId);
  if (!fab) return balances;

  const anyBranchRow = balances.some((b) => b.fabricId === fabricId && b.branchId === branchId);
  const initialOnHand = anyBranchRow ? 0 : Math.max(0, Number(fab.stockByLocation?.[branchId] || 0));
  if (initialOnHand <= 0) return balances;
  const avgCost = Math.max(0, Number(fab.costPrice || 0));
  const seeded: StockBalance = {
    id,
    fabricId,
    variantId: variantId || 'base',
    branchId,
    warehouseLocationId,
    onHandQty: initialOnHand,
    reservedQty: 0,
    inTransitQty: 0,
    availableQty: initialOnHand,
    avgUnitCost: avgCost,
    totalValuation: Math.round((initialOnHand * avgCost + Number.EPSILON) * 100) / 100,
    updatedAt: new Date().toISOString(),
  };
  return [...balances, seeded];
}

function resolveBranchExistingAvgCost(
  balances: StockBalance[],
  fabricId: string,
  variantId: string,
  branchId: string
): number | undefined {
  const showroomId = makeStockBalanceId(fabricId, variantId, getDefaultWarehouseId(branchId, 'showroom'));
  const returnsId = makeStockBalanceId(fabricId, variantId, getDefaultWarehouseId(branchId, 'returns'));
  const backstoreId = makeStockBalanceId(fabricId, variantId, getDefaultWarehouseId(branchId, 'back_store'));
  const match =
    balances.find((b) => b.id === showroomId) ||
    balances.find((b) => b.id === returnsId) ||
    balances.find((b) => b.id === backstoreId) ||
    balances.find((b) => b.fabricId === fabricId && b.branchId === branchId);
  const val = match && Number.isFinite(Number(match.avgUnitCost)) ? Number(match.avgUnitCost) : 0;
  return val > 0 ? val : undefined;
}

export interface ErpOverrideMetadata {
  approvedById?: string;
  approvedByName?: string;
  approvedByRole?: string;
  reason?: string;
  overrideTokenId?: string;
}

export interface ErpExecutionPolicy {
  allowNegativeStock?: boolean;
  allowVarianceOverride?: boolean;
  strictMissingBalance?: boolean;
  allowMigrationSeed?: boolean;
  overrideMetadata?: ErpOverrideMetadata;
}

export function postGlBundleOrThrow(
  snapshot: ErpLedgerContextSnapshot,
  input: CreatePostedJournalInput | null
): { entry?: JournalEntry; lines: JournalLine[] } {
  if (!input) return { lines: [] };
  const res = postBalancedJournalEntry({
    coa: snapshot.coa,
    fiscalPeriods: snapshot.fiscalPeriods,
    existingEntries: snapshot.journalEntries,
    input,
  });
  if (res.isDuplicate) return { lines: [] };
  return { entry: res.entry, lines: res.lines };
}

/** @deprecated Use postGlBundleOrThrow; retained strictly to fail loudly instead of silently dropping JEs */
export function tryPostGlBundle(
  snapshot: ErpLedgerContextSnapshot,
  input: CreatePostedJournalInput | null
): { entry?: JournalEntry; lines: JournalLine[]; error?: string } {
  return postGlBundleOrThrow(snapshot, input);
}

export function orchestrateSaleErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  sale: SaleTransaction,
  policy: ErpExecutionPolicy = {}
): ErpMutationDelta & { updatedSale: SaleTransaction } {
  let workingBalances = [...snapshot.stockBalances];
  const workingMovements = [...snapshot.stockMovements];
  const newBalancesMap = new Map<string, StockBalance>();
  const newMovements: StockMovement[] = [];
  const newCostSnapshots: InventoryCostSnapshot[] = [];

  let totalCogs = 0;
  const allowLegacySeed = Boolean(policy.allowMigrationSeed && !policy.strictMissingBalance);
  const enrichedItems = (sale.items || []).map((item, lineIdx) => {
    const norm = normalizeSaleLineItem(item);
    const fabId = norm.fabricId;
    if (!fabId) return item;
    const variantId = norm.variantId;
    const whId = getDefaultWarehouseId(
      sale.locationId,
      norm.isReturn ? 'returns' : 'showroom'
    );
    workingBalances = ensureSeededBalance(
      workingBalances,
      snapshot.fabrics,
      fabId,
      variantId,
      sale.locationId,
      whId,
      allowLegacySeed
    );
    const qty = norm.quantity;
    if (qty <= 0) return item;

    let returnUnitCost: number | undefined;
    if (norm.isReturn) {
      if (norm.costAtSale !== undefined && Number.isFinite(Number(norm.costAtSale))) {
        returnUnitCost = Number(norm.costAtSale);
      } else {
        returnUnitCost = resolveBranchExistingAvgCost(
          workingBalances,
          fabId,
          variantId,
          sale.locationId
        );
      }
      if (returnUnitCost === undefined) {
        throw new Error(
          `MISSING_COST_DATA: Missing original costAtSale and StockBalance.avgUnitCost for returned SKU ${fabId}.`
        );
      }
    }

    const deltaQty = norm.isReturn ? qty : -qty;
    const movRes = applyStockMovement(
      workingBalances,
      workingMovements,
      {
        fabricId: fabId,
        variantId,
        branchId: sale.locationId,
        warehouseLocationId: whId,
        deltaQty,
        movementType: norm.isReturn ? 'return' : 'sale',
        unitCost: returnUnitCost,
        referenceDocType: 'sale',
        referenceDocId: sale.id,
        referenceNumber: sale.invoiceNumber,
        actorId: snapshot.actorId,
        actorName: snapshot.actorName,
        idempotencyKey: `${sale.idempotencyKey || sale.id}_${fabId}_${variantId}_${norm.isReturn ? 'ret' : 'sale'}_l${lineIdx}`,
        allowNegativeStock: Boolean(policy.allowNegativeStock),
        allowUninitializedBalance: Boolean(
          norm.isReturn || (policy.allowNegativeStock && !policy.strictMissingBalance)
        ),
      }
    );
    if (!movRes.isDuplicate) {
      workingBalances = mergeBalanceIntoWorkingList(workingBalances, movRes.updatedBalance);
      workingMovements.push(movRes.movement);
      newBalancesMap.set(movRes.updatedBalance.id, movRes.updatedBalance);
      newMovements.push(movRes.movement);
      if (movRes.costSnapshot) newCostSnapshots.push(movRes.costSnapshot);
    }
    const lineCogs = Math.abs(movRes.movement.totalCostImpact);
    if (norm.isReturn) {
      totalCogs -= lineCogs;
    } else {
      totalCogs += lineCogs;
    }
    return {
      ...item,
      costAtSale: movRes.movement.unitCostAtEvent,
    };
  });

  const roundedCogs = Math.round((Math.max(0, totalCogs) + Number.EPSILON) * 100) / 100;
  const enrichedSale: SaleTransaction = {
    ...sale,
    items: enrichedItems,
    costOfGoodsSold: roundedCogs,
  };

  const jeInput = buildPosSaleJournalInput(enrichedSale, roundedCogs, snapshot.actorName);
  const posted = postGlBundleOrThrow(snapshot, jeInput);
  if (posted.entry) {
    enrichedSale.journalEntryId = posted.entry.id;
  }

  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: sale.locationId,
    action: policy.allowNegativeStock && policy.overrideMetadata ? 'SALE_NEGATIVE_STOCK_OVERRIDE' : 'SALE_COMPLETED',
    targetEntity: 'sales',
    targetId: sale.id,
    newValue: {
      invoiceNumber: sale.invoiceNumber,
      grandTotal: sale.grandTotal,
      taxTotal: sale.taxTotal,
      costOfGoodsSold: roundedCogs,
      journalEntryId: posted.entry?.id,
      negativeStockOverride: Boolean(policy.allowNegativeStock),
    },
    reason: policy.overrideMetadata?.reason,
    approvedById: policy.overrideMetadata?.approvedById,
    approvedByName: policy.overrideMetadata?.approvedByName,
    referenceTxId: sale.invoiceNumber,
  });

  return {
    updatedSale: enrichedSale,
    newBalances: Array.from(newBalancesMap.values()),
    newMovements,
    newCostSnapshots,
    newJournalEntries: posted.entry ? [posted.entry] : [],
    newJournalLines: posted.lines,
    newAuditEvents: [audit],
  };
}

export function orchestrateSaleVoidErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  sale: SaleTransaction,
  reason: string,
  policy: ErpExecutionPolicy = {}
): ErpMutationDelta & { voidedSale: SaleTransaction } {
  if ((sale as any).status === 'VOIDED' || sale.paymentStatus === 'VOIDED') {
    throw new Error(`ALREADY_VOIDED: Sale ${sale.invoiceNumber} is already voided.`);
  }
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) {
    throw new Error('VALIDATION_FAILED: A void reason (minimum 3 characters) is required.');
  }

  let workingBalances = [...snapshot.stockBalances];
  const workingMovements = [...snapshot.stockMovements];
  const newBalancesMap = new Map<string, StockBalance>();
  const newMovements: StockMovement[] = [];
  const newCostSnapshots: InventoryCostSnapshot[] = [];

  (sale.items || []).forEach((item, lineIdx) => {
    const norm = normalizeSaleLineItem(item);
    if (!norm.fabricId || norm.quantity <= 0) return;
    const whId = getDefaultWarehouseId(sale.locationId, norm.isReturn ? 'returns' : 'showroom');
    const resolvedCost =
      norm.costAtSale !== undefined && Number.isFinite(Number(norm.costAtSale))
        ? Number(norm.costAtSale)
        : resolveBranchExistingAvgCost(workingBalances, norm.fabricId, norm.variantId, sale.locationId);
    if (resolvedCost === undefined) {
      throw new Error(
        `MISSING_COST_DATA: Cannot void sale ${sale.invoiceNumber}; missing costAtSale and StockBalance.avgUnitCost for SKU ${norm.fabricId}.`
      );
    }
    const deltaQty = norm.isReturn ? -norm.quantity : norm.quantity;

    const movRes = applyStockMovement(
      workingBalances,
      workingMovements,
      {
        fabricId: norm.fabricId,
        variantId: norm.variantId,
        branchId: sale.locationId,
        warehouseLocationId: whId,
        deltaQty,
        unitCost: deltaQty > 0 ? resolvedCost : undefined,
        movementType: deltaQty > 0 ? 'return' : 'stock_adjustment',
        referenceDocType: 'sale_void',
        referenceDocId: sale.id,
        referenceNumber: sale.invoiceNumber,
        reason: `Void ${sale.invoiceNumber}: ${cleanReason}`,
        actorId: snapshot.actorId,
        actorName: snapshot.actorName,
        idempotencyKey: `void_${sale.id}_${norm.fabricId}_${norm.variantId}_l${lineIdx}`,
        allowNegativeStock: true,
        allowUninitializedBalance: deltaQty > 0,
      }
    );
    if (!movRes.isDuplicate) {
      workingBalances = mergeBalanceIntoWorkingList(workingBalances, movRes.updatedBalance);
      workingMovements.push(movRes.movement);
      newBalancesMap.set(movRes.updatedBalance.id, movRes.updatedBalance);
      newMovements.push(movRes.movement);
      if (movRes.costSnapshot) newCostSnapshots.push(movRes.costSnapshot);
    }
  });

  const jeInput = buildSaleVoidJournalInput(sale, snapshot.actorName, cleanReason);
  const posted = postGlBundleOrThrow(snapshot, jeInput);
  const nowIso = new Date().toISOString();
  const approverName = policy.overrideMetadata?.approvedByName || snapshot.actorName;

  const voidedSale: SaleTransaction = {
    ...sale,
    status: 'VOIDED',
    paymentStatus: 'VOIDED',
    voidReason: cleanReason,
    authorizedBy: approverName,
    voidedAt: nowIso,
  };

  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: sale.locationId,
    action: 'SALE_VOIDED',
    targetEntity: 'sales',
    targetId: sale.id,
    previousValue: {
      invoiceNumber: sale.invoiceNumber,
      grandTotal: sale.grandTotal,
      paymentStatus: sale.paymentStatus,
    },
    newValue: {
      status: 'VOIDED',
      journalEntryId: posted.entry?.id,
    },
    reason: cleanReason,
    approvedById: policy.overrideMetadata?.approvedById || snapshot.actorId,
    approvedByName: approverName,
    referenceTxId: sale.invoiceNumber,
  });

  return {
    voidedSale,
    newBalances: Array.from(newBalancesMap.values()),
    newMovements,
    newCostSnapshots,
    newJournalEntries: posted.entry ? [posted.entry] : [],
    newJournalLines: posted.lines,
    newAuditEvents: [audit],
  };
}

export function orchestrateReturnErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  ret: ReturnExchangeRecord,
  originalSale?: SaleTransaction,
  policy: ErpExecutionPolicy = {}
): ErpMutationDelta {
  let workingBalances = [...snapshot.stockBalances];
  const workingMovements = [...snapshot.stockMovements];
  const newBalancesMap = new Map<string, StockBalance>();
  const newMovements: StockMovement[] = [];
  const newCostSnapshots: InventoryCostSnapshot[] = [];

  let restockedCostTotal = 0;
  let taxReversedTotal = 0;

  const allowLegacySeed = Boolean(policy.allowMigrationSeed && !policy.strictMissingBalance);
  (ret.returnedItems || []).forEach((ri, rIdx) => {
    const variantId = ri.variantId || 'base';
    const whId = getDefaultWarehouseId(ret.locationId, 'returns');
    const origLine = originalSale?.items?.find(
      (i) => i.fabric?.id === ri.fabricId && (i.selectedVariantId || 'base') === variantId
    );
    const fab = snapshot.fabrics.find((f) => f.id === ri.fabricId);
    const explicitRiCost =
      (ri as any).costAtSale !== undefined && Number.isFinite(Number((ri as any).costAtSale))
        ? Number((ri as any).costAtSale)
        : undefined;
    const historicalCost =
      origLine?.costAtSale !== undefined && Number.isFinite(Number(origLine.costAtSale))
        ? Number(origLine.costAtSale)
        : explicitRiCost !== undefined
        ? explicitRiCost
        : resolveBranchExistingAvgCost(workingBalances, ri.fabricId, variantId, ret.locationId);
    if (historicalCost === undefined) {
      throw new Error(
        `MISSING_COST_DATA: Cannot process return for SKU ${ri.fabricId} without original costAtSale or branch StockBalance.avgUnitCost.`
      );
    }
    const qty = Math.abs(Number(ri.quantity || 0));
    if (qty > 0) {
      const movRes = applyStockMovement(
        workingBalances,
        workingMovements,
        {
          fabricId: ri.fabricId,
          variantId,
          branchId: ret.locationId,
          warehouseLocationId: whId,
          deltaQty: qty,
          unitCost: historicalCost,
          movementType: 'return',
          referenceDocType: 'return',
          referenceDocId: ret.id,
          referenceNumber: ret.returnNumber,
          actorId: snapshot.actorId,
          actorName: snapshot.actorName,
          idempotencyKey: `ret_in_${ret.id}_${ri.fabricId}_${variantId}_l${rIdx}`,
          allowUninitializedBalance: true,
        }
      );
      if (!movRes.isDuplicate) {
        workingBalances = mergeBalanceIntoWorkingList(workingBalances, movRes.updatedBalance);
        workingMovements.push(movRes.movement);
        newBalancesMap.set(movRes.updatedBalance.id, movRes.updatedBalance);
        newMovements.push(movRes.movement);
        if (movRes.costSnapshot) newCostSnapshots.push(movRes.costSnapshot);
      }
      restockedCostTotal += Math.abs(movRes.movement.totalCostImpact);
      if (fab && Number(fab.taxRatePercent || 0) > 0 && Number(ri.refundAmount || 0) > 0) {
        const rate = Number(fab.taxRatePercent || 0);
        taxReversedTotal += (Number(ri.refundAmount) * rate) / (100 + rate);
      }
    }
  });

  (ret.exchangeItems || []).forEach((ei, eIdx) => {
    const norm = normalizeSaleLineItem(ei);
    const fabId = norm.fabricId;
    if (!fabId) return;
    const variantId = norm.variantId;
    const whId = getDefaultWarehouseId(ret.locationId, 'showroom');
    workingBalances = ensureSeededBalance(
      workingBalances,
      snapshot.fabrics,
      fabId,
      variantId,
      ret.locationId,
      whId,
      allowLegacySeed
    );
    const qty = norm.quantity;
    if (qty > 0) {
      const movRes = applyStockMovement(
        workingBalances,
        workingMovements,
        {
          fabricId: fabId,
          variantId,
          branchId: ret.locationId,
          warehouseLocationId: whId,
          deltaQty: -qty,
          movementType: 'sale',
          referenceDocType: 'return_exchange',
          referenceDocId: ret.id,
          referenceNumber: ret.returnNumber,
          actorId: snapshot.actorId,
          actorName: snapshot.actorName,
          idempotencyKey: `ret_out_${ret.id}_${fabId}_${variantId}_l${eIdx}`,
          allowNegativeStock: Boolean(policy.allowNegativeStock),
          allowUninitializedBalance: Boolean(policy.allowNegativeStock && !policy.strictMissingBalance),
        }
      );
      if (!movRes.isDuplicate) {
        workingBalances = mergeBalanceIntoWorkingList(workingBalances, movRes.updatedBalance);
        workingMovements.push(movRes.movement);
        newBalancesMap.set(movRes.updatedBalance.id, movRes.updatedBalance);
        newMovements.push(movRes.movement);
      }
    }
  });

  const jeInput = buildReturnJournalInput({
    ret,
    restockedCostTotal: Math.round((restockedCostTotal + Number.EPSILON) * 100) / 100,
    taxReversedTotal: Math.round((taxReversedTotal + Number.EPSILON) * 100) / 100,
    createdBy: snapshot.actorName,
  });
  const posted = postGlBundleOrThrow(snapshot, jeInput);

  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: ret.locationId,
    action: 'RETURN_EXCHANGE_PROCESSED',
    targetEntity: 'returns',
    targetId: ret.id,
    newValue: {
      returnNumber: ret.returnNumber,
      totalRefundValue: ret.totalRefundValue,
      restockedCostTotal,
      journalEntryId: posted.entry?.id,
    },
    referenceTxId: ret.returnNumber,
  });

  return {
    newBalances: Array.from(newBalancesMap.values()),
    newMovements,
    newCostSnapshots,
    newJournalEntries: posted.entry ? [posted.entry] : [],
    newJournalLines: posted.lines,
    newAuditEvents: [audit],
  };
}

export function orchestrateGrnErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  grn: GoodsReceivedNote
): ErpMutationDelta {
  let workingBalances = [...snapshot.stockBalances];
  const workingMovements = [...snapshot.stockMovements];
  const newBalancesMap = new Map<string, StockBalance>();
  const newMovements: StockMovement[] = [];
  const newCostSnapshots: InventoryCostSnapshot[] = [];

  let acceptedAmount = 0;
  for (const rawItem of grn.items || []) {
    const norm = normalizeGrnLineItem(rawItem);
    if (!norm.fabricId || norm.acceptedMeters <= 0) continue;
    const whId = getDefaultWarehouseId(grn.locationId, 'back_store');
    const movRes = applyStockMovement(
      workingBalances,
      workingMovements,
      {
        fabricId: norm.fabricId,
        variantId: norm.variantId,
        branchId: grn.locationId,
        warehouseLocationId: whId,
        deltaQty: norm.acceptedMeters,
        unitCost: norm.unitCostRate,
        movementType: 'purchase_receipt',
        referenceDocType: 'grn',
        referenceDocId: grn.id,
        referenceNumber: grn.grnNumber,
        actorId: snapshot.actorId,
        actorName: snapshot.actorName,
        idempotencyKey: `grn_${grn.id}_${norm.fabricId}_${norm.variantId}`,
        allowUninitializedBalance: true,
      }
    );
    if (!movRes.isDuplicate) {
      workingBalances = mergeBalanceIntoWorkingList(workingBalances, movRes.updatedBalance);
      workingMovements.push(movRes.movement);
      newBalancesMap.set(movRes.updatedBalance.id, movRes.updatedBalance);
      newMovements.push(movRes.movement);
      if (movRes.costSnapshot) newCostSnapshots.push(movRes.costSnapshot);
    }
    acceptedAmount += Math.abs(movRes.movement.totalCostImpact);
  }

  const jeInput =
    acceptedAmount > 0
      ? buildGrnJournalInput({
          grnId: grn.id,
          grnNumber: grn.grnNumber,
          supplierId: grn.supplierId,
          supplierName: grn.supplierName,
          locationId: grn.locationId,
          date: grn.date,
          acceptedAmount,
          createdBy: snapshot.actorName,
        })
      : null;

  const posted = postGlBundleOrThrow(snapshot, jeInput);
  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: grn.locationId,
    action: 'GRN_RECEIVED',
    targetEntity: 'goodsReceivedNotes',
    targetId: grn.id,
    newValue: {
      grnNumber: grn.grnNumber,
      acceptedAmount,
      journalEntryId: posted.entry?.id,
    },
    referenceTxId: grn.grnNumber,
  });

  return {
    newBalances: Array.from(newBalancesMap.values()),
    newMovements,
    newCostSnapshots,
    newJournalEntries: posted.entry ? [posted.entry] : [],
    newJournalLines: posted.lines,
    newAuditEvents: [audit],
  };
}

export function orchestrateTransferDispatchErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  stn: StockTransferNote,
  policy: ErpExecutionPolicy = {}
): ErpMutationDelta & { updatedStn: StockTransferNote } {
  if (stn.status === 'confirmed_received' || stn.status === 'received' || stn.status === 'cancelled') {
    throw new Error(`Cannot dispatch transfer ${stn.stnNumber}: status is already "${stn.status}".`);
  }
  if (stn.inTransitDispatched) {
    throw new Error(`Transfer ${stn.stnNumber} has already been dispatched into In-Transit.`);
  }

  const fromLoc = stn.fromLocationId || stn.sourceLocationId || '';
  if (!fromLoc) {
    throw new Error(`Transfer ${stn.stnNumber} is missing origin branch ID.`);
  }

  let workingBalances = [...snapshot.stockBalances];
  const workingMovements = [...snapshot.stockMovements];
  const newBalancesMap = new Map<string, StockBalance>();
  const newMovements: StockMovement[] = [];
  let totalTransferCost = 0;

  const allowLegacySeed = Boolean(policy.allowMigrationSeed && !policy.strictMissingBalance);
  const updatedItems = (stn.items || []).map((item, lineIdx) => {
    const norm = normalizeTransferLineItem(item);
    const qty = norm.dispatchedQty;
    if (!norm.fabricId || qty <= 0) return item;
    const whOut = getDefaultWarehouseId(fromLoc, 'showroom');
    const whTransit = getDefaultWarehouseId(fromLoc, 'in_transit');

    workingBalances = ensureSeededBalance(
      workingBalances,
      snapshot.fabrics,
      norm.fabricId,
      norm.variantId,
      fromLoc,
      whOut,
      allowLegacySeed
    );

    const movRes = applyStockMovement(
      workingBalances,
      workingMovements,
      {
        fabricId: norm.fabricId,
        variantId: norm.variantId,
        branchId: fromLoc,
        warehouseLocationId: whOut,
        toWarehouseLocationId: whTransit,
        deltaQty: -qty,
        movementType: 'transfer_out',
        referenceDocType: 'stock_transfer',
        referenceDocId: stn.id,
        referenceNumber: stn.stnNumber,
        actorId: snapshot.actorId,
        actorName: snapshot.actorName,
        idempotencyKey: `stn_out_${stn.id}_${norm.fabricId}_l${lineIdx}`,
        allowNegativeStock: Boolean(policy.allowNegativeStock),
        allowUninitializedBalance: Boolean(policy.allowNegativeStock && !policy.strictMissingBalance),
      }
    );
    if (!movRes.isDuplicate) {
      const withTransit: StockBalance = {
        ...movRes.updatedBalance,
        inTransitQty: Number(((movRes.updatedBalance.inTransitQty || 0) + qty).toFixed(4)),
      };
      workingBalances = mergeBalanceIntoWorkingList(workingBalances, withTransit);
      workingMovements.push(movRes.movement);
      newBalancesMap.set(withTransit.id, withTransit);
      newMovements.push(movRes.movement);
    }
    totalTransferCost = Math.round((totalTransferCost + Math.abs(movRes.movement.totalCostImpact) + Number.EPSILON) * 100) / 100;
    return {
      ...item,
      unitCostPrice: movRes.movement.unitCostAtEvent,
    };
  });

  const jeInput =
    totalTransferCost > 0
      ? buildStockTransferDispatchJournalInput({
          stnId: stn.id,
          stnNumber: stn.stnNumber,
          fromLocationId: fromLoc,
          date: (stn.dispatchDate || new Date().toISOString()).slice(0, 10),
          totalTransferCost,
          createdBy: snapshot.actorName,
        })
      : null;

  const posted = postGlBundleOrThrow(snapshot, jeInput);
  const nowIso = new Date().toISOString();
  const updatedStn: StockTransferNote = {
    ...stn,
    items: updatedItems,
    inTransitDispatched: true,
    inTransitDispatchedAt: nowIso,
    inTransitTotalCost: totalTransferCost,
  };

  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: fromLoc,
    action: 'STN_DISPATCHED_IN_TRANSIT',
    targetEntity: 'stockTransferNotes',
    targetId: stn.id,
    newValue: { stnNumber: stn.stnNumber, totalTransferCost, journalEntryId: posted.entry?.id },
    referenceTxId: stn.stnNumber,
  });

  return {
    updatedStn,
    newBalances: Array.from(newBalancesMap.values()),
    newMovements,
    newCostSnapshots: [],
    newJournalEntries: posted.entry ? [posted.entry] : [],
    newJournalLines: posted.lines,
    newAuditEvents: [audit],
  };
}

export function orchestrateTransferReceiptErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  stn: StockTransferNote,
  verifiedItems?: { fabricId: string; metersReceived: number }[]
): ErpMutationDelta & { updatedStn: StockTransferNote } {
  if (stn.status === 'confirmed_received' || stn.status === 'received' || Boolean(stn.receiptConfirmedAt)) {
    throw new Error(`Transfer ${stn.stnNumber} has already been received and confirmed.`);
  }
  if (stn.status === 'cancelled') {
    throw new Error(`Transfer ${stn.stnNumber} is cancelled and cannot be received.`);
  }

  const fromLoc = stn.fromLocationId || stn.sourceLocationId || '';
  const toLoc = stn.toLocationId || stn.destinationLocationId || '';
  if (!fromLoc || !toLoc) {
    throw new Error(`Transfer ${stn.stnNumber} is missing origin or destination branch ID.`);
  }

  let workingBalances = [...snapshot.stockBalances];
  const workingMovements = [...snapshot.stockMovements];
  const newBalancesMap = new Map<string, StockBalance>();
  const newMovements: StockMovement[] = [];
  const newCostSnapshots: InventoryCostSnapshot[] = [];

  let receivedCost = 0;
  let shortageLossCost = 0;

  (stn.items || []).forEach((item, lineIdx) => {
    const dispatchedQty = Number(item.metersToTransfer ?? item.metersTransferred ?? 0);
    if (dispatchedQty <= 0) return;

    const verifiedMatch = verifiedItems?.find((v) => v.fabricId === item.fabricId);
    const receivedQty = verifiedMatch !== undefined ? Number(verifiedMatch.metersReceived) : dispatchedQty;
    if (receivedQty < 0) {
      throw new Error(`Received quantity for ${item.fabricName} cannot be negative.`);
    }

    // Resolve exact dispatched AVCO unit cost (stamped item cost -> origin transfer_out movement -> origin balance AVCO)
    const whOut = getDefaultWarehouseId(fromLoc, 'showroom');
    const outBalanceId = makeStockBalanceId(item.fabricId, 'base', whOut);
    const existingOut = workingBalances.find((b) => b.id === outBalanceId);
    const originMovement = workingMovements.find(
      (m) =>
        m.referenceDocId === stn.id &&
        m.fabricId === item.fabricId &&
        m.movementType === 'transfer_out'
    );
    const unitCost =
      item.unitCostPrice !== undefined && Number.isFinite(Number(item.unitCostPrice)) && Number(item.unitCostPrice) >= 0
        ? Number(item.unitCostPrice)
        : originMovement
        ? Number(originMovement.unitCostAtEvent)
        : existingOut
        ? Number(existingOut.avgUnitCost)
        : undefined;

    // Clear in-transit balance at origin atomically with strict >= dispatchedQty guard
    if (!existingOut || Number(existingOut.inTransitQty || 0) + 0.0001 < dispatchedQty) {
      throw new Error(
        `Insufficient in-transit quantity at origin (${fromLoc}) for ${item.fabricName}: inTransit=${existingOut?.inTransitQty || 0}, expected=${dispatchedQty}. Dispatch must complete before receipt.`
      );
    }
    if (unitCost === undefined || !Number.isFinite(unitCost) || unitCost <= 0) {
      throw new Error(
        `MISSING_COST_DATA: Missing positive dispatched unit cost for transfer ${stn.stnNumber} SKU ${item.fabricId}.`
      );
    }

    const cleared: StockBalance = {
      ...existingOut,
      inTransitQty: Math.max(0, Number((existingOut.inTransitQty - dispatchedQty).toFixed(4))),
      updatedAt: new Date().toISOString(),
    };
    workingBalances = mergeBalanceIntoWorkingList(workingBalances, cleared);
    newBalancesMap.set(cleared.id, cleared);

    if (receivedQty > 0) {
      const whIn = getDefaultWarehouseId(toLoc, 'showroom');
      const movRes = applyStockMovement(
        workingBalances,
        workingMovements,
        {
          fabricId: item.fabricId,
          variantId: 'base',
          branchId: toLoc,
          fromWarehouseLocationId: whOut,
          warehouseLocationId: whIn,
          deltaQty: receivedQty,
          unitCost,
          movementType: 'transfer_in',
          referenceDocType: 'stock_transfer',
          referenceDocId: stn.id,
          referenceNumber: stn.stnNumber,
          actorId: snapshot.actorId,
          actorName: snapshot.actorName,
          idempotencyKey: `stn_in_${stn.id}_${item.fabricId}_l${lineIdx}`,
          allowUninitializedBalance: true,
        }
      );
      if (!movRes.isDuplicate) {
        workingBalances = mergeBalanceIntoWorkingList(workingBalances, movRes.updatedBalance);
        workingMovements.push(movRes.movement);
        newBalancesMap.set(movRes.updatedBalance.id, movRes.updatedBalance);
        newMovements.push(movRes.movement);
        if (movRes.costSnapshot) newCostSnapshots.push(movRes.costSnapshot);
      }
      receivedCost = Math.round((receivedCost + Math.abs(movRes.movement.totalCostImpact) + Number.EPSILON) * 100) / 100;
    }

    const dispatchedCost = Math.round((dispatchedQty * unitCost + Number.EPSILON) * 100) / 100;
    const lineReceivedCost = Math.round((receivedQty * unitCost + Number.EPSILON) * 100) / 100;
    if (dispatchedQty > receivedQty) {
      shortageLossCost = Math.round((shortageLossCost + Math.max(0, dispatchedCost - lineReceivedCost) + Number.EPSILON) * 100) / 100;
    }
  });

  const jeInput =
    receivedCost + shortageLossCost > 0
      ? buildStockTransferReceiptJournalInput({
          stnId: stn.id,
          stnNumber: stn.stnNumber,
          fromLocationId: fromLoc,
          toLocationId: toLoc,
          date: new Date().toISOString().slice(0, 10),
          receivedCost,
          shortageLossCost,
          createdBy: snapshot.actorName,
        })
      : null;

  const posted = postGlBundleOrThrow(snapshot, jeInput);
  const nowIso = new Date().toISOString();
  const updatedStn: StockTransferNote = {
    ...stn,
    status: 'confirmed_received',
    receivedDate: nowIso,
    receiptConfirmedAt: nowIso,
  };

  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: toLoc,
    action: 'STN_RECEIPT_CONFIRMED',
    targetEntity: 'stockTransferNotes',
    targetId: stn.id,
    newValue: { stnNumber: stn.stnNumber, receivedCost, shortageLossCost, journalEntryId: posted.entry?.id },
    referenceTxId: stn.stnNumber,
  });

  return {
    updatedStn,
    newBalances: Array.from(newBalancesMap.values()),
    newMovements,
    newCostSnapshots,
    newJournalEntries: posted.entry ? [posted.entry] : [],
    newJournalLines: posted.lines,
    newAuditEvents: [audit],
  };
}

export function orchestrateTailoringConsumptionErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  order: TailoringOrder,
  policy: ErpExecutionPolicy = {}
): ErpMutationDelta & { updatedOrder: TailoringOrder } {
  const { fabricId, variantId, meters } = normalizeTailoringOrderConsumption(order);
  if (!fabricId || meters <= 0 || order.materialConsumedMovementId) {
    return {
      updatedOrder: order,
      newBalances: [],
      newMovements: [],
      newCostSnapshots: [],
      newJournalEntries: [],
      newJournalLines: [],
      newAuditEvents: [],
    };
  }

  let workingBalances = [...snapshot.stockBalances];
  const whId = getDefaultWarehouseId(order.locationId, 'showroom');
  const allowLegacySeed = Boolean(policy.allowMigrationSeed && !policy.strictMissingBalance);
  workingBalances = ensureSeededBalance(
    workingBalances,
    snapshot.fabrics,
    fabricId,
    variantId,
    order.locationId,
    whId,
    allowLegacySeed
  );

  const movRes = applyStockMovement(
    workingBalances,
    snapshot.stockMovements,
    {
      fabricId,
      variantId,
      branchId: order.locationId,
      warehouseLocationId: whId,
      deltaQty: -meters,
      movementType: 'tailoring_consumption',
      referenceDocType: 'tailoring_order',
      referenceDocId: order.id,
      referenceNumber: order.orderNumber,
      reason: `Tailoring garment ${order.garmentType} consumption`,
      actorId: snapshot.actorId,
      actorName: snapshot.actorName,
      idempotencyKey: `tlr_cons_${order.id}_${fabricId}`,
      allowNegativeStock: Boolean(policy.allowNegativeStock),
      allowUninitializedBalance: Boolean(policy.allowNegativeStock && !policy.strictMissingBalance),
    }
  );

  const actualMaterialCost = Math.abs(movRes.movement.totalCostImpact);
  const jeInput =
    actualMaterialCost > 0
      ? buildTailoringConsumptionJournalInput({
          order,
          materialCost: actualMaterialCost,
          createdBy: snapshot.actorName,
        })
      : null;
  const posted = postGlBundleOrThrow(snapshot, jeInput);

  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: order.locationId,
    action: 'TAILORING_FABRIC_CONSUMED',
    targetEntity: 'tailoringOrders',
    targetId: order.id,
    newValue: {
      fabricId,
      meters,
      actualMaterialCost,
      unitCost: movRes.movement.unitCostAtEvent,
      journalEntryId: posted.entry?.id,
    },
    referenceTxId: order.orderNumber,
  });

  const updatedOrder: TailoringOrder = {
    ...order,
    actualMaterialCost,
    materialUnitCostAtConsumption: movRes.movement.unitCostAtEvent,
    materialConsumedMovementId: movRes.movement.id,
  };

  return {
    updatedOrder,
    newBalances: movRes.isDuplicate ? [] : [movRes.updatedBalance],
    newMovements: movRes.isDuplicate ? [] : [movRes.movement],
    newCostSnapshots: movRes.costSnapshot ? [movRes.costSnapshot] : [],
    newJournalEntries: posted.entry ? [posted.entry] : [],
    newJournalLines: posted.lines,
    newAuditEvents: [audit],
  };
}

let manualAdjustmentSeq = 0;

export function orchestrateManualStockAdjustmentErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  params: {
    fabricId: string;
    variantId?: string;
    branchId: string;
    warehouseLocationId?: string;
    deltaQty: number;
    unitCost?: number;
    movementType: StockMovementType;
    reason: string;
    idempotencyKey?: string;
    allowNegativeStock?: boolean;
    strictMissingBalance?: boolean;
    overrideMetadata?: ErpOverrideMetadata;
  }
): ErpMutationDelta {
  const whId = params.warehouseLocationId || getDefaultWarehouseId(params.branchId, 'showroom');
  const workingBalances = snapshot.stockBalances;
  const fab = snapshot.fabrics.find((f) => f.id === params.fabricId);
  manualAdjustmentSeq += 1;
  const uniqSuffix = `${Date.now()}_${manualAdjustmentSeq}_${Math.random().toString(36).slice(2, 6)}`;
  const input: RecordStockMovementInput = {
    fabricId: params.fabricId,
    variantId: params.variantId || 'base',
    branchId: params.branchId,
    warehouseLocationId: whId,
    deltaQty: params.deltaQty,
    unitCost: params.unitCost,
    movementType: params.movementType,
    referenceDocType: 'manual_adjustment',
    referenceDocId: `adj_${uniqSuffix}`,
    reason: params.reason,
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    idempotencyKey: params.idempotencyKey || `adj_${params.fabricId}_${uniqSuffix}`,
    allowNegativeStock: Boolean(params.allowNegativeStock),
    allowUninitializedBalance: params.deltaQty > 0 || Boolean(params.allowNegativeStock && !params.strictMissingBalance),
  };
  const movRes = applyStockMovement(
    workingBalances,
    snapshot.stockMovements,
    input
  );

  // Post Inventory / Shrinkage GL journal for non-zero cost impact
  const costAmt = Math.abs(movRes.movement.totalCostImpact);
  const jeInput: CreatePostedJournalInput | null =
    costAmt > 0
      ? {
          postingDate: new Date().toISOString().slice(0, 10),
          locationId: params.branchId,
          sourceModule: 'stock_adjustment',
          sourceDocumentId: movRes.movement.id,
          sourceReference: movRes.movement.movementNumber,
          description: `Stock ${params.movementType}: ${fab?.name || params.fabricId} (${params.reason})`,
          idempotencyKey: `je_adj_${movRes.movement.id}`,
          createdBy: snapshot.actorName,
          lines:
            params.deltaQty < 0
              ? [
                  { controlType: 'shrinkage_damage', debit: costAmt, locationId: params.branchId, memo: params.reason },
                  { controlType: 'inventory', credit: costAmt, locationId: params.branchId, memo: movRes.movement.movementNumber },
                ]
              : [
                  { controlType: 'inventory', debit: costAmt, locationId: params.branchId, memo: params.reason },
                  { controlType: 'opening_balance_equity', credit: costAmt, locationId: params.branchId, memo: movRes.movement.movementNumber },
                ],
        }
      : null;

  const posted = postGlBundleOrThrow(snapshot, jeInput);
  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: params.branchId,
    action: params.overrideMetadata ? 'STOCK_ADJUSTED_WITH_OVERRIDE' : 'STOCK_ADJUSTED',
    targetEntity: 'stockBalances',
    targetId: movRes.updatedBalance.id,
    newValue: {
      deltaQty: params.deltaQty,
      balanceAfter: movRes.movement.balanceAfter,
      costImpact: movRes.movement.totalCostImpact,
      journalEntryId: posted.entry?.id,
    },
    reason: params.overrideMetadata?.reason || params.reason,
    approvedById: params.overrideMetadata?.approvedById,
    approvedByName: params.overrideMetadata?.approvedByName,
    referenceTxId: movRes.movement.movementNumber,
  });

  return {
    newBalances: [movRes.updatedBalance],
    newMovements: [movRes.movement],
    newCostSnapshots: movRes.costSnapshot ? [movRes.costSnapshot] : [],
    newJournalEntries: posted.entry ? [posted.entry] : [],
    newJournalLines: posted.lines,
    newAuditEvents: [audit],
  };
}

export function orchestrateCashExpenseErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  tx: CashTransaction
): ErpMutationDelta {
  if (tx.type !== 'cash_out' || tx.category === 'sale' || tx.category === 'supplier_payment') {
    return {
      newBalances: [],
      newMovements: [],
      newCostSnapshots: [],
      newJournalEntries: [],
      newJournalLines: [],
      newAuditEvents: [],
    };
  }
  const jeInput = buildCashExpenseJournalInput(tx, snapshot.actorName);
  const posted = postGlBundleOrThrow(snapshot, jeInput);
  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: tx.locationId,
    action: 'CASH_EXPENSE_POSTED',
    targetEntity: 'cashTransactions',
    targetId: tx.id,
    newValue: { amount: tx.amount, category: tx.category, journalEntryId: posted.entry?.id },
    reason: tx.description,
    referenceTxId: tx.referenceId || tx.id,
  });
  return {
    newBalances: [],
    newMovements: [],
    newCostSnapshots: [],
    newJournalEntries: posted.entry ? [posted.entry] : [],
    newJournalLines: posted.lines,
    newAuditEvents: [audit],
  };
}

export function orchestrateCustomerPaymentErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  params: {
    txId: string;
    customerId: string;
    customerName: string;
    locationId: string;
    date: string;
    amount: number;
    paymentMode: string;
    referenceNumber?: string;
  }
): ErpMutationDelta {
  const jeInput = buildCustomerPaymentJournalInput({
    ...params,
    createdBy: snapshot.actorName,
  });
  const posted = postGlBundleOrThrow(snapshot, jeInput);
  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: params.locationId,
    action: 'CUSTOMER_CREDIT_PAYMENT',
    targetEntity: 'customerCreditTxs',
    targetId: params.txId,
    newValue: { amount: params.amount, paymentMode: params.paymentMode, journalEntryId: posted.entry?.id },
    referenceTxId: params.referenceNumber || params.txId,
  });
  return {
    newBalances: [],
    newMovements: [],
    newCostSnapshots: [],
    newJournalEntries: posted.entry ? [posted.entry] : [],
    newJournalLines: posted.lines,
    newAuditEvents: [audit],
  };
}

export function orchestrateChequeStatusErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  cheque: ChequeRecord,
  newStatus: ChequeRecord['status']
): ErpMutationDelta {
  if (newStatus !== 'cleared' && newStatus !== 'bounced') {
    return {
      newBalances: [],
      newMovements: [],
      newCostSnapshots: [],
      newJournalEntries: [],
      newJournalLines: [],
      newAuditEvents: [],
    };
  }
  const amt = Math.round((Number(cheque.amount || 0) + Number.EPSILON) * 100) / 100;
  if (amt <= 0) {
    return {
      newBalances: [],
      newMovements: [],
      newCostSnapshots: [],
      newJournalEntries: [],
      newJournalLines: [],
      newAuditEvents: [],
    };
  }
  const loc = cheque.locationId || 'loc_main';
  let jeInput: CreatePostedJournalInput | null = null;
  if (newStatus === 'cleared') {
    jeInput =
      cheque.type === 'received'
        ? {
            postingDate: new Date().toISOString().slice(0, 10),
            locationId: loc,
            sourceModule: 'cheque_clear',
            sourceDocumentId: cheque.id,
            sourceReference: cheque.chequeNumber,
            description: `Customer Cheque #${cheque.chequeNumber} Cleared`,
            idempotencyKey: `je_chq_clr_${cheque.id}`,
            createdBy: snapshot.actorName,
            lines: [
              { controlType: 'bank', debit: amt, locationId: loc, memo: `Cleared #${cheque.chequeNumber}` },
              { controlType: 'cheque_clearing', credit: amt, locationId: loc, memo: `Cheque #${cheque.chequeNumber}` },
            ],
          }
        : {
            postingDate: new Date().toISOString().slice(0, 10),
            locationId: loc,
            sourceModule: 'cheque_clear',
            sourceDocumentId: cheque.id,
            sourceReference: cheque.chequeNumber,
            description: `Issued Supplier Cheque #${cheque.chequeNumber} Cleared`,
            idempotencyKey: `je_chq_clr_${cheque.id}`,
            createdBy: snapshot.actorName,
            lines: [
              { controlType: 'cheque_clearing', debit: amt, locationId: loc, memo: `Cleared #${cheque.chequeNumber}` },
              { controlType: 'bank', credit: amt, locationId: loc, memo: `Cheque #${cheque.chequeNumber}` },
            ],
          };
  } else {
    jeInput =
      cheque.type === 'received'
        ? {
            postingDate: new Date().toISOString().slice(0, 10),
            locationId: loc,
            sourceModule: 'cheque_bounce',
            sourceDocumentId: cheque.id,
            sourceReference: cheque.chequeNumber,
            description: `Customer Cheque #${cheque.chequeNumber} Bounced — Reclassified to AR`,
            idempotencyKey: `je_chq_bnc_${cheque.id}`,
            createdBy: snapshot.actorName,
            lines: [
              { controlType: 'ar', debit: amt, locationId: loc, partyType: 'customer', partyId: cheque.partyId, memo: `Bounced #${cheque.chequeNumber}` },
              { controlType: 'cheque_clearing', credit: amt, locationId: loc, memo: `Bounce reversal #${cheque.chequeNumber}` },
            ],
          }
        : {
            postingDate: new Date().toISOString().slice(0, 10),
            locationId: loc,
            sourceModule: 'cheque_bounce',
            sourceDocumentId: cheque.id,
            sourceReference: cheque.chequeNumber,
            description: `Issued Cheque #${cheque.chequeNumber} Bounced — AP Reinstated`,
            idempotencyKey: `je_chq_bnc_${cheque.id}`,
            createdBy: snapshot.actorName,
            lines: [
              { controlType: 'cheque_clearing', debit: amt, locationId: loc, memo: `Bounce reversal #${cheque.chequeNumber}` },
              { controlType: 'ap', credit: amt, locationId: loc, partyType: 'supplier', partyId: cheque.partyId, memo: `AP reinstated #${cheque.chequeNumber}` },
            ],
          };
  }
  const posted = postGlBundleOrThrow(snapshot, jeInput);
  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: loc,
    action: `CHEQUE_${newStatus.toUpperCase()}`,
    targetEntity: 'cheques',
    targetId: cheque.id,
    newValue: { chequeNumber: cheque.chequeNumber, amount: amt, journalEntryId: posted.entry?.id },
    referenceTxId: cheque.chequeNumber,
  });
  return {
    newBalances: [],
    newMovements: [],
    newCostSnapshots: [],
    newJournalEntries: posted.entry ? [posted.entry] : [],
    newJournalLines: posted.lines,
    newAuditEvents: [audit],
  };
}

export function orchestrateSupplierInvoiceErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  params: {
    invoiceInput: Omit<SupplierInvoice, 'id' | 'invoiceNumber' | 'threeWayMatchStatus' | 'matchVarianceAmount' | 'createdAt' | 'createdBy' | 'journalEntryId'>;
    existingCount: number;
    po?: InwardPurchaseOrder;
    grn?: GoodsReceivedNote;
    existingInvoices?: SupplierInvoice[];
    approveOverride?: boolean;
  }
): ErpMutationDelta & { invoice: SupplierInvoice } {
  if (params.invoiceInput.grnId && params.existingInvoices?.some((inv) => inv.grnId === params.invoiceInput.grnId && inv.status !== 'voided')) {
    throw new Error(`GRN ${params.invoiceInput.grnNumber || params.invoiceInput.grnId} already has an active supplier invoice linked.`);
  }

  const draftInvoice: SupplierInvoice = {
    ...params.invoiceInput,
    id: `sinv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    invoiceNumber: `SINV-${new Date().getFullYear().toString().slice(-2)}-${String(params.existingCount + 1).padStart(4, '0')}`,
    threeWayMatchStatus: 'pending',
    matchVarianceAmount: 0,
    createdBy: snapshot.actorName,
    createdAt: new Date().toISOString(),
  };

  const matchResult = evaluateThreeWayMatch({
    po: params.po,
    grn: params.grn,
    invoiceLines: draftInvoice.lines,
  });

  const threeWayMatchStatus = params.approveOverride
    ? 'approved_override'
    : matchResult.status;

  const finalInvoice: SupplierInvoice = {
    ...draftInvoice,
    threeWayMatchStatus,
    matchVarianceAmount: matchResult.varianceAmount,
    matchNotes: matchResult.issues.join(' | '),
    status: threeWayMatchStatus === 'variance_hold' ? 'draft' : 'posted',
  };

  let posted: { entry?: JournalEntry; lines: JournalLine[] } = { lines: [] };
  if (finalInvoice.status === 'posted') {
    const jeInput = buildSupplierInvoiceJournalInput(finalInvoice, snapshot.actorName);
    posted = postGlBundleOrThrow(snapshot, jeInput);
    if (posted.entry) {
      finalInvoice.journalEntryId = posted.entry.id;
    }
  }

  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: finalInvoice.locationId,
    action: 'SUPPLIER_INVOICE_CREATED',
    targetEntity: 'supplierInvoices',
    targetId: finalInvoice.id,
    newValue: {
      invoiceNumber: finalInvoice.invoiceNumber,
      grandTotal: finalInvoice.grandTotal,
      threeWayMatchStatus: finalInvoice.threeWayMatchStatus,
      journalEntryId: posted.entry?.id,
    },
    referenceTxId: finalInvoice.invoiceNumber,
  });

  return {
    invoice: finalInvoice,
    newBalances: [],
    newMovements: [],
    newCostSnapshots: [],
    newJournalEntries: posted.entry ? [posted.entry] : [],
    newJournalLines: posted.lines,
    newAuditEvents: [audit],
  };
}

export function orchestrateSupplierPaymentErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  params: {
    txId: string;
    supplier: Supplier;
    locationId: string;
    date: string;
    amount: number;
    paymentMethod: string;
    referenceNumber?: string;
    existingInvoices: SupplierInvoice[];
  }
): ErpMutationDelta & { updatedInvoices: SupplierInvoice[]; newAllocations: PaymentAllocation[] } {
  const allocRes = allocatePaymentAcrossSupplierInvoices({
    paymentTransactionId: params.txId,
    supplierId: params.supplier.id,
    paymentAmount: params.amount,
    allocatedDate: params.date,
    createdBy: snapshot.actorName,
    invoices: params.existingInvoices,
  });

  const jeInput = buildSupplierPaymentJournalInput({
    txId: params.txId,
    supplierId: params.supplier.id,
    supplierName: params.supplier.name,
    locationId: params.locationId,
    date: params.date,
    amount: params.amount,
    paymentMethod: params.paymentMethod,
    referenceNumber: params.referenceNumber,
    createdBy: snapshot.actorName,
  });
  const posted = postGlBundleOrThrow(snapshot, jeInput);

  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: params.locationId,
    action: 'SUPPLIER_PAYMENT_POSTED',
    targetEntity: 'supplierTransactions',
    targetId: params.txId,
    newValue: {
      supplierName: params.supplier.name,
      amount: params.amount,
      paymentMethod: params.paymentMethod,
      allocationsCount: allocRes.allocations.length,
      journalEntryId: posted.entry?.id,
    },
    referenceTxId: params.referenceNumber || params.txId,
  });

  return {
    updatedInvoices: allocRes.updatedInvoices,
    newAllocations: allocRes.allocations,
    newBalances: [],
    newMovements: [],
    newCostSnapshots: [],
    newJournalEntries: posted.entry ? [posted.entry] : [],
    newJournalLines: posted.lines,
    newAuditEvents: [audit],
  };
}
