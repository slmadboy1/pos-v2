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
  buildStockTransferDispatchJournalInput,
  buildStockTransferReceiptJournalInput,
  buildSupplierInvoiceJournalInput,
  buildSupplierPaymentJournalInput,
  buildTailoringConsumptionJournalInput,
  CreatePostedJournalInput,
  postBalancedJournalEntry,
} from './accountingEngine';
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
 * Ensures a StockBalance row exists in the working array for a fabric at a branch/warehouse
 * before applying an outbound movement, seeding from FabricItem.stockByLocation if needed.
 */
function ensureSeededBalance(
  balances: StockBalance[],
  fabrics: FabricItem[],
  fabricId: string,
  variantId: string,
  branchId: string,
  warehouseLocationId: string
): StockBalance[] {
  const id = makeStockBalanceId(fabricId, variantId, warehouseLocationId);
  if (balances.some((b) => b.id === id)) return balances;

  const fab = fabrics.find((f) => f.id === fabricId);
  if (!fab) return balances;

  // Compute unallocated stock on this branch from FabricItem if no balance rows exist yet for this SKU+branch
  const anyBranchRow = balances.some((b) => b.fabricId === fabricId && b.branchId === branchId);
  const initialOnHand = anyBranchRow ? 0 : Math.max(0, Number(fab.stockByLocation?.[branchId] || 0));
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

export function tryPostGlBundle(
  snapshot: ErpLedgerContextSnapshot,
  input: CreatePostedJournalInput | null
): { entry?: JournalEntry; lines: JournalLine[]; error?: string } {
  if (!input) return { lines: [] };
  try {
    const res = postBalancedJournalEntry({
      coa: snapshot.coa,
      fiscalPeriods: snapshot.fiscalPeriods,
      existingEntries: snapshot.journalEntries,
      input,
    });
    if (res.isDuplicate) return { lines: [] };
    return { entry: res.entry, lines: res.lines };
  } catch (err: any) {
    return { lines: [], error: err?.message || 'GL posting skipped' };
  }
}

export function orchestrateSaleErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  sale: SaleTransaction
): ErpMutationDelta & { updatedSale: SaleTransaction } {
  let workingBalances = [...snapshot.stockBalances];
  const workingMovements = [...snapshot.stockMovements];
  const newBalancesMap = new Map<string, StockBalance>();
  const newMovements: StockMovement[] = [];
  const newCostSnapshots: InventoryCostSnapshot[] = [];

  let totalCogs = 0;
  const enrichedItems = (sale.items || []).map((item) => {
    const fabId = item.fabric?.id;
    if (!fabId) return item;
    const variantId = item.selectedVariantId || 'base';
    const whId = getDefaultWarehouseId(
      sale.locationId,
      item.isReturn ? 'returns' : 'showroom'
    );
    workingBalances = ensureSeededBalance(
      workingBalances,
      snapshot.fabrics,
      fabId,
      variantId,
      sale.locationId,
      whId
    );
    const qty = Math.abs(Number(item.quantity || 0));
    if (qty <= 0) return item;

    const deltaQty = item.isReturn ? qty : -qty;
    try {
      const movRes = applyStockMovement(
        workingBalances,
        workingMovements,
        {
          fabricId: fabId,
          variantId,
          branchId: sale.locationId,
          warehouseLocationId: whId,
          deltaQty,
          movementType: item.isReturn ? 'return' : 'sale',
          unitCost: item.isReturn ? Number(item.costAtSale ?? item.fabric?.costPrice ?? 0) : undefined,
          referenceDocType: 'sale',
          referenceDocId: sale.id,
          referenceNumber: sale.invoiceNumber,
          actorId: snapshot.actorId,
          actorName: snapshot.actorName,
          idempotencyKey: `${sale.idempotencyKey || sale.id}_${fabId}_${variantId}_${item.isReturn ? 'ret' : 'sale'}`,
          allowNegativeStock: true, // POS UI already enforces physical checks / overrides
        },
        Number(item.fabric?.costPrice || 0)
      );
      if (!movRes.isDuplicate) {
        workingBalances = mergeBalanceIntoWorkingList(workingBalances, movRes.updatedBalance);
        workingMovements.push(movRes.movement);
        newBalancesMap.set(movRes.updatedBalance.id, movRes.updatedBalance);
        newMovements.push(movRes.movement);
        if (movRes.costSnapshot) newCostSnapshots.push(movRes.costSnapshot);
      }
      const lineCogs = Math.abs(movRes.movement.totalCostImpact);
      if (item.isReturn) {
        totalCogs -= lineCogs;
      } else {
        totalCogs += lineCogs;
      }
      return {
        ...item,
        costAtSale: movRes.movement.unitCostAtEvent,
      };
    } catch {
      const fallbackUnit = Number(item.fabric?.costPrice || 0);
      totalCogs += (item.isReturn ? -1 : 1) * qty * fallbackUnit;
      return { ...item, costAtSale: fallbackUnit };
    }
  });

  const roundedCogs = Math.round((Math.max(0, totalCogs) + Number.EPSILON) * 100) / 100;
  const enrichedSale: SaleTransaction = {
    ...sale,
    items: enrichedItems,
    costOfGoodsSold: roundedCogs,
  };

  const jeInput = buildPosSaleJournalInput(enrichedSale, roundedCogs, snapshot.actorName);
  const posted = tryPostGlBundle(snapshot, jeInput);
  if (posted.entry) {
    enrichedSale.journalEntryId = posted.entry.id;
  }

  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: sale.locationId,
    action: 'SALE_COMPLETED',
    targetEntity: 'sales',
    targetId: sale.id,
    newValue: {
      invoiceNumber: sale.invoiceNumber,
      grandTotal: sale.grandTotal,
      taxTotal: sale.taxTotal,
      costOfGoodsSold: roundedCogs,
      journalEntryId: posted.entry?.id,
    },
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

export function orchestrateReturnErpEffects(
  snapshot: ErpLedgerContextSnapshot,
  ret: ReturnExchangeRecord,
  originalSale?: SaleTransaction
): ErpMutationDelta {
  let workingBalances = [...snapshot.stockBalances];
  const workingMovements = [...snapshot.stockMovements];
  const newBalancesMap = new Map<string, StockBalance>();
  const newMovements: StockMovement[] = [];
  const newCostSnapshots: InventoryCostSnapshot[] = [];

  let restockedCostTotal = 0;
  let taxReversedTotal = 0;

  for (const ri of ret.returnedItems || []) {
    const variantId = ri.variantId || 'base';
    const whId = getDefaultWarehouseId(ret.locationId, 'returns');
    workingBalances = ensureSeededBalance(
      workingBalances,
      snapshot.fabrics,
      ri.fabricId,
      variantId,
      ret.locationId,
      whId
    );
    const origLine = originalSale?.items?.find(
      (i) => i.fabric?.id === ri.fabricId && (i.selectedVariantId || 'base') === variantId
    );
    const fab = snapshot.fabrics.find((f) => f.id === ri.fabricId);
    const historicalCost = Number(origLine?.costAtSale ?? fab?.costPrice ?? 0);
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
          idempotencyKey: `ret_in_${ret.id}_${ri.fabricId}_${variantId}`,
        },
        historicalCost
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
  }

  for (const ei of ret.exchangeItems || []) {
    const fabId = ei.fabric?.id;
    if (!fabId) continue;
    const variantId = ei.selectedVariantId || 'base';
    const whId = getDefaultWarehouseId(ret.locationId, 'showroom');
    workingBalances = ensureSeededBalance(
      workingBalances,
      snapshot.fabrics,
      fabId,
      variantId,
      ret.locationId,
      whId
    );
    const qty = Math.abs(Number(ei.quantity || 0));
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
          idempotencyKey: `ret_out_${ret.id}_${fabId}_${variantId}`,
          allowNegativeStock: true,
        },
        Number(ei.fabric?.costPrice || 0)
      );
      if (!movRes.isDuplicate) {
        workingBalances = mergeBalanceIntoWorkingList(workingBalances, movRes.updatedBalance);
        workingMovements.push(movRes.movement);
        newBalancesMap.set(movRes.updatedBalance.id, movRes.updatedBalance);
        newMovements.push(movRes.movement);
      }
    }
  }

  const jeInput = buildReturnJournalInput({
    ret,
    restockedCostTotal: Math.round((restockedCostTotal + Number.EPSILON) * 100) / 100,
    taxReversedTotal: Math.round((taxReversedTotal + Number.EPSILON) * 100) / 100,
    createdBy: snapshot.actorName,
  });
  const posted = tryPostGlBundle(snapshot, jeInput);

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
  for (const item of grn.items || []) {
    if (!item.fabricIdTarget || Number(item.acceptedMeters || 0) <= 0) continue;
    const whId = getDefaultWarehouseId(grn.locationId, 'back_store');
    workingBalances = ensureSeededBalance(
      workingBalances,
      snapshot.fabrics,
      item.fabricIdTarget,
      'base',
      grn.locationId,
      whId
    );
    const movRes = applyStockMovement(
      workingBalances,
      workingMovements,
      {
        fabricId: item.fabricIdTarget,
        variantId: 'base',
        branchId: grn.locationId,
        warehouseLocationId: whId,
        deltaQty: Number(item.acceptedMeters),
        unitCost: Number(item.unitCostRate || 0),
        movementType: 'purchase_receipt',
        referenceDocType: 'grn',
        referenceDocId: grn.id,
        referenceNumber: grn.grnNumber,
        actorId: snapshot.actorId,
        actorName: snapshot.actorName,
        idempotencyKey: `grn_${grn.id}_${item.fabricIdTarget}`,
      },
      Number(item.unitCostRate || 0)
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

  const posted = tryPostGlBundle(snapshot, jeInput);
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
  stn: StockTransferNote
): ErpMutationDelta {
  const fromLoc = stn.fromLocationId || stn.sourceLocationId || '';
  let workingBalances = [...snapshot.stockBalances];
  const workingMovements = [...snapshot.stockMovements];
  const newBalancesMap = new Map<string, StockBalance>();
  const newMovements: StockMovement[] = [];
  let totalTransferCost = 0;

  for (const item of stn.items || []) {
    const qty = Number(item.metersToTransfer ?? item.metersTransferred ?? 0);
    if (!item.fabricId || qty <= 0) continue;
    const whOut = getDefaultWarehouseId(fromLoc, 'showroom');
    const whTransit = getDefaultWarehouseId(fromLoc, 'in_transit');

    workingBalances = ensureSeededBalance(
      workingBalances,
      snapshot.fabrics,
      item.fabricId,
      'base',
      fromLoc,
      whOut
    );

    const movRes = applyStockMovement(
      workingBalances,
      workingMovements,
      {
        fabricId: item.fabricId,
        variantId: 'base',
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
        idempotencyKey: `stn_out_${stn.id}_${item.fabricId}`,
        allowNegativeStock: true,
      },
      Number(snapshot.fabrics.find((f) => f.id === item.fabricId)?.costPrice || 0)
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
    totalTransferCost += Math.abs(movRes.movement.totalCostImpact);
  }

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

  const posted = tryPostGlBundle(snapshot, jeInput);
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
): ErpMutationDelta {
  const fromLoc = stn.fromLocationId || stn.sourceLocationId || '';
  const toLoc = stn.toLocationId || stn.destinationLocationId || '';
  let workingBalances = [...snapshot.stockBalances];
  const workingMovements = [...snapshot.stockMovements];
  const newBalancesMap = new Map<string, StockBalance>();
  const newMovements: StockMovement[] = [];
  const newCostSnapshots: InventoryCostSnapshot[] = [];

  let receivedCost = 0;
  let shortageLossCost = 0;

  for (const item of stn.items || []) {
    const dispatchedQty = Number(item.metersToTransfer ?? item.metersTransferred ?? 0);
    const verifiedMatch = verifiedItems?.find((v) => v.fabricId === item.fabricId);
    const receivedQty = verifiedMatch !== undefined ? Number(verifiedMatch.metersReceived) : dispatchedQty;
    const fab = snapshot.fabrics.find((f) => f.id === item.fabricId);
    const unitCost = Number(fab?.costPrice || 0);

    // Clear in-transit balance at origin
    const whOut = getDefaultWarehouseId(fromLoc, 'showroom');
    const outBalanceId = makeStockBalanceId(item.fabricId, 'base', whOut);
    const existingOut = workingBalances.find((b) => b.id === outBalanceId);
    if (existingOut && existingOut.inTransitQty > 0) {
      const cleared: StockBalance = {
        ...existingOut,
        inTransitQty: Math.max(0, Number((existingOut.inTransitQty - dispatchedQty).toFixed(4))),
        updatedAt: new Date().toISOString(),
      };
      workingBalances = mergeBalanceIntoWorkingList(workingBalances, cleared);
      newBalancesMap.set(cleared.id, cleared);
    }

    if (receivedQty > 0) {
      const whIn = getDefaultWarehouseId(toLoc, 'showroom');
      workingBalances = ensureSeededBalance(
        workingBalances,
        snapshot.fabrics,
        item.fabricId,
        'base',
        toLoc,
        whIn
      );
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
          idempotencyKey: `stn_in_${stn.id}_${item.fabricId}`,
        },
        unitCost
      );
      if (!movRes.isDuplicate) {
        workingBalances = mergeBalanceIntoWorkingList(workingBalances, movRes.updatedBalance);
        workingMovements.push(movRes.movement);
        newBalancesMap.set(movRes.updatedBalance.id, movRes.updatedBalance);
        newMovements.push(movRes.movement);
        if (movRes.costSnapshot) newCostSnapshots.push(movRes.costSnapshot);
      }
      receivedCost += Math.abs(movRes.movement.totalCostImpact);
    }

    if (dispatchedQty > receivedQty) {
      shortageLossCost += (dispatchedQty - receivedQty) * unitCost;
    }
  }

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

  const posted = tryPostGlBundle(snapshot, jeInput);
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
  order: TailoringOrder
): ErpMutationDelta & { updatedOrder: TailoringOrder } {
  const fabricId = order.linkedFabricId;
  const meters = Number(order.fabricMetersConsumed ?? order.storeFabricMeters ?? 0);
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
  workingBalances = ensureSeededBalance(
    workingBalances,
    snapshot.fabrics,
    fabricId,
    'base',
    order.locationId,
    whId
  );

  const fab = snapshot.fabrics.find((f) => f.id === fabricId);
  const movRes = applyStockMovement(
    workingBalances,
    snapshot.stockMovements,
    {
      fabricId,
      variantId: 'base',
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
      allowNegativeStock: true,
    },
    Number(fab?.costPrice || 0)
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
  const posted = tryPostGlBundle(snapshot, jeInput);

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
  }
): ErpMutationDelta {
  const whId = params.warehouseLocationId || getDefaultWarehouseId(params.branchId, 'showroom');
  const workingBalances = ensureSeededBalance(
    snapshot.stockBalances,
    snapshot.fabrics,
    params.fabricId,
    params.variantId || 'base',
    params.branchId,
    whId
  );
  const fab = snapshot.fabrics.find((f) => f.id === params.fabricId);
  const input: RecordStockMovementInput = {
    fabricId: params.fabricId,
    variantId: params.variantId || 'base',
    branchId: params.branchId,
    warehouseLocationId: whId,
    deltaQty: params.deltaQty,
    unitCost: params.unitCost,
    movementType: params.movementType,
    referenceDocType: 'manual_adjustment',
    referenceDocId: `adj_${Date.now()}`,
    reason: params.reason,
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    idempotencyKey: `adj_${params.fabricId}_${Date.now()}`,
  };
  const movRes = applyStockMovement(
    workingBalances,
    snapshot.stockMovements,
    input,
    Number(fab?.costPrice || 0)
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

  const posted = tryPostGlBundle(snapshot, jeInput);
  const audit = buildImmutableAuditEvent({
    actorId: snapshot.actorId,
    actorName: snapshot.actorName,
    actorRole: snapshot.actorRole,
    branchId: params.branchId,
    action: 'STOCK_ADJUSTED',
    targetEntity: 'stockBalances',
    targetId: movRes.updatedBalance.id,
    newValue: {
      deltaQty: params.deltaQty,
      balanceAfter: movRes.movement.balanceAfter,
      costImpact: movRes.movement.totalCostImpact,
      journalEntryId: posted.entry?.id,
    },
    reason: params.reason,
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
  const posted = tryPostGlBundle(snapshot, jeInput);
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
  const posted = tryPostGlBundle(snapshot, jeInput);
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
  const posted = tryPostGlBundle(snapshot, jeInput);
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
    approveOverride?: boolean;
  }
): ErpMutationDelta & { invoice: SupplierInvoice } {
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
    posted = tryPostGlBundle(snapshot, jeInput);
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
  const posted = tryPostGlBundle(snapshot, jeInput);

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
