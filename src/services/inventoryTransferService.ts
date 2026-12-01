import {
  ErpExecutionPolicy,
  ErpLedgerContextSnapshot,
  ErpMutationDelta,
  orchestrateManualStockAdjustmentErpEffects,
  orchestrateTransferDispatchErpEffects,
  orchestrateTransferReceiptErpEffects,
} from '../erp/erpOrchestrator';
import {
  Location,
  StockMovementType,
  StockTransfer,
  StockTransferNote,
} from '../types';
import {
  ErpExecutionResult,
  runAuthoritativeStockAdjustTx,
  runAuthoritativeTransferDispatchTx,
  runAuthoritativeTransferReceiptTx,
} from './erpTransactionExecutor';

/**
 * Normalizes legacy StockTransfer records into StockTransferNote shape so both workflows
 * share ONE single atomic In-Transit GL (DR 1210 / CR 1200) and stock-ledger pipeline.
 */
export function convertLegacyTransferToStn(
  trf: StockTransfer,
  locations: Location[],
  actorName: string
): StockTransferNote {
  const fromLoc = locations.find((l) => l.id === trf.fromLocationId);
  const toLoc = locations.find((l) => l.id === trf.toLocationId);
  const totalMeters = (trf.items || []).reduce((s, i) => s + Number(i.quantity || 0), 0);

  return {
    id: trf.id,
    stnNumber: trf.transferNumber,
    transferNumber: trf.transferNumber,
    fromLocationId: trf.fromLocationId,
    fromLocationName: fromLoc?.name || trf.fromLocationId,
    sourceLocationId: trf.fromLocationId,
    sourceLocationName: fromLoc?.name || trf.fromLocationId,
    toLocationId: trf.toLocationId,
    toLocationName: toLoc?.name || trf.toLocationId,
    destinationLocationId: trf.toLocationId,
    destinationLocationName: toLoc?.name || trf.toLocationId,
    date: trf.date,
    dispatchDate: trf.date,
    status: trf.status === 'received' ? 'confirmed_received' : 'on_the_way',
    items: (trf.items || []).map((it) => ({
      fabricId: it.fabricId,
      fabricName: it.fabricName,
      fabricCode: '',
      unit: it.unit || 'meters',
      metersToTransfer: Number(it.quantity || 0),
      metersTransferred: Number(it.quantity || 0),
    })),
    totalMeters,
    dispatchedBy: trf.transferredBy || actorName,
    notes: trf.notes,
    inTransitDispatched: Boolean((trf as any).inTransitDispatched),
    inTransitDispatchedAt: (trf as any).inTransitDispatchedAt,
    inTransitTotalCost: (trf as any).inTransitTotalCost,
    receiptConfirmedAt: (trf as any).receiptConfirmedAt,
  };
}

export async function executeManualStockAdjustment(params: {
  isOnline: boolean;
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
  overrideToken?: string;
}): Promise<ErpExecutionResult> {
  return runAuthoritativeStockAdjustTx({
    isOnline: params.isOnline,
    snapshot: params.snapshot,
    fabricId: params.fabricId,
    variantId: params.variantId,
    branchId: params.branchId,
    warehouseLocationId: params.warehouseLocationId,
    deltaQty: params.deltaQty,
    unitCost: params.unitCost,
    movementType: params.movementType,
    reason: params.reason,
    allowNegativeStock: params.allowNegativeStock,
    overrideToken: params.overrideToken,
    localFallback: (): ErpMutationDelta =>
      orchestrateManualStockAdjustmentErpEffects(params.snapshot, {
        fabricId: params.fabricId,
        variantId: params.variantId,
        branchId: params.branchId,
        warehouseLocationId: params.warehouseLocationId,
        deltaQty: params.deltaQty,
        unitCost: params.unitCost,
        movementType: params.movementType,
        reason: params.reason,
        allowNegativeStock: params.allowNegativeStock,
      }),
  });
}

export async function executeTransferStageDispatch(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  stn: StockTransferNote;
  policy: ErpExecutionPolicy;
  collectionName?: 'stockTransferNotes' | 'stockTransfers';
  overrideToken?: string;
}): Promise<ErpExecutionResult<{ updatedStn: StockTransferNote }>> {
  return runAuthoritativeTransferDispatchTx({
    isOnline: params.isOnline,
    snapshot: params.snapshot,
    stn: params.stn,
    policy: params.policy,
    collectionName: params.collectionName,
    overrideToken: params.overrideToken,
    localFallback: () =>
      orchestrateTransferDispatchErpEffects(params.snapshot, params.stn, params.policy),
  });
}

export async function executeTransferReceipt(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  stn: StockTransferNote;
  verifiedItems?: { fabricId: string; metersReceived: number }[];
  collectionName?: 'stockTransferNotes' | 'stockTransfers';
  overrideToken?: string;
}): Promise<ErpExecutionResult<{ updatedStn: StockTransferNote }>> {
  return runAuthoritativeTransferReceiptTx({
    isOnline: params.isOnline,
    snapshot: params.snapshot,
    stn: params.stn,
    verifiedItems: params.verifiedItems,
    collectionName: params.collectionName,
    overrideToken: params.overrideToken,
    localFallback: () =>
      orchestrateTransferReceiptErpEffects(
        params.snapshot,
        params.stn,
        params.verifiedItems
      ),
  });
}
