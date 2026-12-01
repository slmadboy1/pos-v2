import {
  FabricItem,
  InventoryCostSnapshot,
  StockBalance,
  StockMovement,
  StockMovementType,
} from '../types';
import { getDefaultWarehouseId } from './warehouseEngine';

function roundQty(val: number): number {
  return Math.round((Number(val || 0) + Number.EPSILON) * 10000) / 10000;
}

function roundMoney(val: number): number {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

export function makeStockBalanceId(
  fabricId: string,
  variantId: string = 'base',
  warehouseLocationId: string
): string {
  return `${fabricId}__${variantId || 'base'}__${warehouseLocationId}`;
}

export function computeAvailableQty(onHandQty: number, reservedQty: number): number {
  return roundQty(Math.max(0, Number(onHandQty || 0) - Number(reservedQty || 0)));
}

export interface RecordStockMovementInput {
  fabricId: string;
  variantId?: string;
  branchId: string;
  warehouseLocationId?: string;
  fromWarehouseLocationId?: string;
  toWarehouseLocationId?: string;
  deltaQty: number;
  movementType: StockMovementType;
  unitCost?: number;
  referenceDocType: string;
  referenceDocId: string;
  referenceNumber?: string;
  reason?: string;
  actorId: string;
  actorName: string;
  idempotencyKey: string;
  allowNegativeStock?: boolean;
  allowUninitializedBalance?: boolean;
  /** @deprecated Ignored for normal operations; fallback costing is strictly limited to opening_stock / erp_migration / opening_backfill / initial_stock_seeding. */
  allowFallbackCost?: boolean;
  timestamp?: string;
}

export interface RecordStockMovementResult {
  movement: StockMovement;
  updatedBalance: StockBalance;
  costSnapshot?: InventoryCostSnapshot;
  isDuplicate?: boolean;
}

/**
 * Applies a single immutable stock movement against current StockBalance[] using Branch AVCO costing.
 * Returns the immutable StockMovement, updated StockBalance, and optional InventoryCostSnapshot.
 */
export function applyStockMovement(
  currentBalances: StockBalance[],
  existingMovements: StockMovement[],
  input: RecordStockMovementInput,
  fallbackCostPrice = 0
): RecordStockMovementResult {
  const variantId = input.variantId || 'base';
  const warehouseLocationId =
    input.warehouseLocationId ||
    (input.deltaQty >= 0 ? input.toWarehouseLocationId : input.fromWarehouseLocationId) ||
    getDefaultWarehouseId(input.branchId, 'showroom');

  const isMigrationOrOpening =
    input.movementType === 'opening_stock' ||
    input.referenceDocType === 'erp_migration' ||
    input.referenceDocType === 'opening_backfill' ||
    input.referenceDocType === 'initial_stock_seeding';

  // 1. Idempotency guard: never post same movement twice
  const existingDup = existingMovements.find(
    (m) =>
      m.idempotencyKey === input.idempotencyKey &&
      m.fabricId === input.fabricId &&
      m.variantId === variantId &&
      m.movementType === input.movementType
  );
  const balanceId = makeStockBalanceId(input.fabricId, variantId, warehouseLocationId);
  const foundBalance = currentBalances.find((b) => b.id === balanceId);

  if (existingDup) {
    return {
      movement: existingDup,
      updatedBalance: foundBalance || {
        id: balanceId,
        fabricId: input.fabricId,
        variantId,
        branchId: input.branchId,
        warehouseLocationId,
        onHandQty: 0,
        reservedQty: 0,
        inTransitQty: 0,
        availableQty: 0,
        avgUnitCost: existingDup.unitCostAtEvent ?? (isMigrationOrOpening ? Math.max(0, Number(fallbackCostPrice || 0)) : 0),
        totalValuation: 0,
        updatedAt: input.timestamp || new Date().toISOString(),
      },
      isDuplicate: true,
    };
  }

  const ts = input.timestamp || new Date().toISOString();
  const delta = roundQty(input.deltaQty);
  if (delta === 0) {
    throw new Error('Stock movement deltaQty cannot be zero.');
  }

  if (delta < 0 && !foundBalance && !input.allowUninitializedBalance) {
    throw new Error(
      `MISSING_STOCK_BALANCE: Stock balance not initialized for ${input.fabricId} (${variantId}) at ${warehouseLocationId}. Run ERP opening backfill or GRN first.`
    );
  }

  const hasExplicitUnitCost =
    input.unitCost !== undefined && Number.isFinite(Number(input.unitCost)) && Number(input.unitCost) >= 0;
  const hasExplicitPositiveUnitCost =
    input.unitCost !== undefined && Number.isFinite(Number(input.unitCost)) && Number(input.unitCost) > 0;

  if (!foundBalance && !hasExplicitUnitCost && !isMigrationOrOpening) {
    throw new Error(
      `MISSING_COST_DATA: Authoritative inventory cost is unavailable for ${input.fabricId} (${variantId}) at ${warehouseLocationId}.`
    );
  }

  const isNormalCostedMovement =
    input.movementType === 'sale' ||
    input.movementType === 'return' ||
    input.movementType === 'transfer_out' ||
    input.movementType === 'transfer_in' ||
    input.movementType === 'stock_adjustment' ||
    input.movementType === 'damage' ||
    input.movementType === 'tailoring_consumption';

  if (isNormalCostedMovement && !isMigrationOrOpening) {
    const existingPositiveAvg = Boolean(foundBalance && Number(foundBalance.avgUnitCost || 0) > 0);
    if (delta < 0 && !existingPositiveAvg) {
      throw new Error(
        `MISSING_COST_DATA: Authoritative inventory cost is unavailable (avgUnitCost <= 0) for ${input.fabricId} (${variantId}) at ${warehouseLocationId}.`
      );
    }
    if (delta > 0 && !hasExplicitPositiveUnitCost && !existingPositiveAvg) {
      throw new Error(
        `MISSING_COST_DATA: Authoritative incoming unit cost (> 0) is unavailable for ${input.movementType} on ${input.fabricId} (${variantId}) at ${warehouseLocationId}.`
      );
    }
  }

  const resolvedSeedCost = hasExplicitUnitCost
    ? Number(input.unitCost)
    : isMigrationOrOpening
    ? Math.max(0, Number(fallbackCostPrice || 0))
    : 0;

  const existingBalance: StockBalance = foundBalance || {
    id: balanceId,
    fabricId: input.fabricId,
    variantId,
    branchId: input.branchId,
    warehouseLocationId,
    onHandQty: 0,
    reservedQty: 0,
    inTransitQty: 0,
    availableQty: 0,
    avgUnitCost: resolvedSeedCost,
    totalValuation: 0,
    updatedAt: ts,
  };

  const prevOnHand = roundQty(existingBalance.onHandQty);
  const prevAvailable = computeAvailableQty(prevOnHand, existingBalance.reservedQty);

  // Enforce available stock check on outbound movements
  if (delta < 0 && !input.allowNegativeStock && Math.abs(delta) > prevAvailable + 0.0001) {
    throw new Error(
      `INSUFFICIENT_AVAILABLE_STOCK: Insufficient available stock for ${input.fabricId} (${variantId}) in ${warehouseLocationId}: available ${prevAvailable}, requested ${Math.abs(delta)}.`
    );
  }

  const nextOnHand = roundQty(prevOnHand + delta);
  const prevAvgCost = foundBalance
    ? Math.max(0, Number(foundBalance.avgUnitCost ?? 0))
    : resolvedSeedCost;
  let unitCostAtEvent = prevAvgCost;
  let newAvgCost = prevAvgCost;
  let costSnapshot: InventoryCostSnapshot | undefined;

  if (delta > 0) {
    // Inbound receipt / return / opening stock recalculates branch AVCO
    const incomingCost = hasExplicitUnitCost ? Number(input.unitCost) : prevAvgCost;
    unitCostAtEvent = incomingCost;
    if (prevOnHand <= 0) {
      newAvgCost = incomingCost;
    } else if (nextOnHand > 0) {
      newAvgCost = roundMoney(
        (prevOnHand * prevAvgCost + delta * incomingCost) / nextOnHand
      );
    }
  } else {
    // Outbound sale / tailoring / damage / transfer out locks the current AVCO unit cost
    unitCostAtEvent = prevAvgCost;
    newAvgCost = prevAvgCost;
  }

  const movementId = `mov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const movementNumber = `STK-${ts.slice(0, 10).replace(/-/g, '')}-${String(
    existingMovements.length + 1
  ).padStart(5, '0')}`;

  const totalCostImpact = roundMoney(delta * unitCostAtEvent);
  const nextAvailable = computeAvailableQty(nextOnHand, existingBalance.reservedQty);
  const totalValuation = roundMoney(Math.max(0, nextOnHand) * newAvgCost);

  const movement: StockMovement = {
    id: movementId,
    movementNumber,
    timestamp: ts,
    fabricId: input.fabricId,
    variantId,
    branchId: input.branchId,
    fromWarehouseLocationId: delta < 0 ? input.fromWarehouseLocationId || warehouseLocationId : input.fromWarehouseLocationId,
    toWarehouseLocationId: delta > 0 ? input.toWarehouseLocationId || warehouseLocationId : input.toWarehouseLocationId,
    deltaQty: delta,
    balanceAfter: nextOnHand,
    movementType: input.movementType,
    unitCostAtEvent,
    totalCostImpact,
    referenceDocType: input.referenceDocType,
    referenceDocId: input.referenceDocId,
    referenceNumber: input.referenceNumber,
    reason: input.reason,
    actorId: input.actorId,
    actorName: input.actorName,
    idempotencyKey: input.idempotencyKey,
  };

  const updatedBalance: StockBalance = {
    ...existingBalance,
    onHandQty: nextOnHand,
    availableQty: nextAvailable,
    avgUnitCost: newAvgCost,
    totalValuation,
    updatedAt: ts,
  };

  if (Math.abs(newAvgCost - prevAvgCost) > 0.001 || input.movementType === 'opening_stock') {
    costSnapshot = {
      id: `csnap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: ts,
      fabricId: input.fabricId,
      variantId,
      branchId: input.branchId,
      previousAvgCost: prevAvgCost,
      newAvgCost,
      onHandAfter: nextOnHand,
      triggerMovementId: movementId,
    };
  }

  return { movement, updatedBalance, costSnapshot };
}

/**
 * Reserves or releases stock (e.g. layaway, tailored hold, storefront checkout reservation)
 * without altering OnHand physical count.
 */
export function updateStockReservation(
  currentBalances: StockBalance[],
  params: {
    fabricId: string;
    variantId?: string;
    branchId: string;
    warehouseLocationId?: string;
    reserveDeltaQty: number; // + to reserve, - to release
  }
): StockBalance {
  const variantId = params.variantId || 'base';
  const whId = params.warehouseLocationId || getDefaultWarehouseId(params.branchId, 'showroom');
  const balanceId = makeStockBalanceId(params.fabricId, variantId, whId);
  const existing = currentBalances.find((b) => b.id === balanceId);
  if (!existing) {
    throw new Error(`Cannot reserve stock: balance record not found for ${balanceId}`);
  }
  const nextReserved = roundQty(existing.reservedQty + params.reserveDeltaQty);
  if (nextReserved < 0) {
    throw new Error('Reserved stock quantity cannot become negative.');
  }
  if (nextReserved > existing.onHandQty + 0.0001) {
    throw new Error(
      `Cannot reserve ${nextReserved} units when onHand is ${existing.onHandQty}.`
    );
  }
  return {
    ...existing,
    reservedQty: nextReserved,
    availableQty: computeAvailableQty(existing.onHandQty, nextReserved),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Computes branch-level aggregate OnHand, Reserved, InTransit, Available, and AVCO valuation
 * for any FabricItem across its warehouse balances.
 */
export function getBranchStockSummary(
  balances: StockBalance[],
  fabricId: string,
  branchId: string,
  variantId?: string
): {
  onHandQty: number;
  reservedQty: number;
  inTransitQty: number;
  availableQty: number;
  avgUnitCost: number;
  totalValuation: number;
} {
  const matching = balances.filter(
    (b) =>
      b.fabricId === fabricId &&
      b.branchId === branchId &&
      (variantId ? b.variantId === variantId : true)
  );
  if (matching.length === 0) {
    return {
      onHandQty: 0,
      reservedQty: 0,
      inTransitQty: 0,
      availableQty: 0,
      avgUnitCost: 0,
      totalValuation: 0,
    };
  }
  const onHandQty = roundQty(matching.reduce((s, b) => s + Number(b.onHandQty || 0), 0));
  const reservedQty = roundQty(matching.reduce((s, b) => s + Number(b.reservedQty || 0), 0));
  const inTransitQty = roundQty(matching.reduce((s, b) => s + Number(b.inTransitQty || 0), 0));
  const totalValuation = roundMoney(matching.reduce((s, b) => s + Number(b.totalValuation || 0), 0));
  const avgUnitCost = onHandQty > 0 ? roundMoney(totalValuation / onHandQty) : Number(matching[0].avgUnitCost || 0);
  return {
    onHandQty,
    reservedQty,
    inTransitQty,
    availableQty: computeAvailableQty(onHandQty, reservedQty),
    avgUnitCost,
    totalValuation,
  };
}

export interface SkuTraceabilityReport {
  fabricId: string;
  branchId: string;
  onHandQty: number;
  reservedQty: number;
  inTransitQty: number;
  availableQty: number;
  avgUnitCost: number;
  reconstructedQtyFromMovements: number;
  isReconciled: boolean;
  movements: Array<StockMovement & { runningBalance: number }>;
}

/**
 * Answers "Why is this SKU showing N units right now?" by replaying chronological StockMovements
 * and cross-checking against live StockBalance totals.
 */
export function explainSkuStockBalance(
  fabric: Pick<FabricItem, 'id' | 'costPrice' | 'stockByLocation'>,
  branchId: string,
  balances: StockBalance[],
  movements: StockMovement[],
  variantId?: string
): SkuTraceabilityReport {
  const summary = getBranchStockSummary(balances, fabric.id, branchId, variantId);
  const branchMovements = movements
    .filter(
      (m) =>
        m.fabricId === fabric.id &&
        m.branchId === branchId &&
        (variantId ? m.variantId === variantId : true)
    )
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  let running = 0;
  const annotated = branchMovements.map((m) => {
    running = roundQty(running + Number(m.deltaQty || 0));
    return {
      ...m,
      runningBalance: running,
    };
  });

  const liveOnHand =
    balances.some((b) => b.fabricId === fabric.id && b.branchId === branchId)
      ? summary.onHandQty
      : roundQty(Number(fabric.stockByLocation?.[branchId] || 0));

  return {
    fabricId: fabric.id,
    branchId,
    onHandQty: liveOnHand,
    reservedQty: summary.reservedQty,
    inTransitQty: summary.inTransitQty,
    availableQty: computeAvailableQty(liveOnHand, summary.reservedQty),
    avgUnitCost: summary.avgUnitCost || Number(fabric.costPrice || 0),
    reconstructedQtyFromMovements: running,
    isReconciled: Math.abs(running - liveOnHand) < 0.001,
    movements: annotated.reverse(),
  };
}

/**
 * Projects StockBalance aggregates back into legacy FabricItem.stockByLocation (OnHand)
 * so existing UI views remain synchronized without altering operational calculations.
 */
export function deriveLegacyStockByLocation(
  fabricId: string,
  balances: StockBalance[],
  existingMap: Record<string, number> = {}
): Record<string, number> {
  const next: Record<string, number> = { ...existingMap };
  const byBranch = new Map<string, number>();
  for (const b of balances) {
    if (b.fabricId !== fabricId) continue;
    byBranch.set(b.branchId, roundQty((byBranch.get(b.branchId) || 0) + b.onHandQty));
  }
  for (const [branchId, qty] of byBranch.entries()) {
    next[branchId] = qty;
  }
  return next;
}
