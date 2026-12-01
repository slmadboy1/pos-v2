import { deriveLegacyStockByLocation } from '../erp/stockLedgerEngine';
import {
  FabricItem,
  StockBalance,
  StockTransferDiscrepancy,
  StockTransferNote,
  StockTransferStatus,
  StockTransferTimelineEvent,
} from '../types';

export function buildTransferStageDispatchDraft(params: {
  stn: StockTransferNote;
  newStage: StockTransferStatus;
  operatorName: string;
  details?: {
    notes?: string;
    driverOrCourierName?: string;
    driverPhone?: string;
    vehicleNumber?: string;
    operatorName?: string;
  };
  dateStr?: string;
}): {
  candidateStn: StockTransferNote;
  shouldDispatchInTransit: boolean;
} {
  const {
    stn,
    newStage,
    operatorName,
    details,
    dateStr = new Date().toISOString().replace('T', ' ').slice(0, 19),
  } = params;

  const event: StockTransferTimelineEvent = {
    id: `evt_${Date.now()}`,
    stage: newStage,
    timestamp: dateStr,
    performedBy: operatorName,
    notes: details?.notes,
    driverName: details?.driverOrCourierName || stn.driverOrCourierName,
    driverPhone: details?.driverPhone || stn.driverPhone,
    vehicleNumber: details?.vehicleNumber || stn.vehicleNumber,
  };

  const shouldDispatchInTransit =
    (newStage === 'loaded_to_vehicle' || newStage === 'on_the_way') && !stn.inTransitDispatched;

  const candidateStn: StockTransferNote = {
    ...stn,
    status: newStage,
    driverOrCourierName: details?.driverOrCourierName || stn.driverOrCourierName,
    driverPhone: details?.driverPhone || stn.driverPhone,
    vehicleNumber: details?.vehicleNumber || stn.vehicleNumber,
    notes: details?.notes
      ? `${stn.notes ? stn.notes + ' | ' : ''}[${newStage}]: ${details.notes}`
      : stn.notes,
    timeline: [...(stn.timeline || []), event],
    ...(newStage === 'packed' ? { packedDate: dateStr, packedBy: operatorName } : {}),
    ...(newStage === 'loaded_to_vehicle' ? { loadedDate: dateStr, loadedBy: operatorName } : {}),
    ...(newStage === 'on_the_way' ? { onWayDate: dateStr } : {}),
    ...(newStage === 'handing_over' ? { handingOverDate: dateStr, handedOverBy: operatorName } : {}),
  };

  return { candidateStn, shouldDispatchInTransit };
}

export function buildConfirmedTransferReceiptDraft(params: {
  stn: StockTransferNote;
  fabrics: FabricItem[];
  managerName: string;
  inspectionNotes?: string;
  verifiedItems?: { fabricId: string; metersReceived: number }[];
  discrepancies?: StockTransferDiscrepancy[];
  receivingManagerPin?: string;
  dateStr?: string;
}): {
  confirmedDraft: StockTransferNote;
  totalVarianceM: number;
  totalVarianceC: number;
  hasDisc: boolean;
} {
  const {
    stn,
    fabrics,
    managerName,
    inspectionNotes,
    verifiedItems,
    discrepancies,
    receivingManagerPin,
    dateStr = new Date().toISOString().replace('T', ' ').slice(0, 19),
  } = params;

  let totalVarianceM = 0;
  let totalVarianceC = 0;
  stn.items.forEach((item) => {
    const fab = fabrics.find((f) => f.id === item.fabricId);
    const transferMeters = item.metersToTransfer ?? item.metersTransferred ?? 0;
    const verifiedMatch = verifiedItems?.find((v) => v.fabricId === item.fabricId);
    const actualReceivedMeters =
      verifiedMatch !== undefined ? verifiedMatch.metersReceived : transferMeters;
    const variance = actualReceivedMeters - transferMeters;
    totalVarianceM += variance;
    totalVarianceC += Math.abs(variance) * (fab?.costPrice || item.dispatchedUnitCost || item.unitCostPrice || 0);
  });

  const hasDisc = Boolean(
    discrepancies && discrepancies.length > 0 && discrepancies.some((d) => d.varianceMeters !== 0)
  );
  const timelineEvent: StockTransferTimelineEvent = {
    id: `evt_${Date.now()}`,
    stage: 'confirmed_received',
    timestamp: dateStr,
    performedBy: managerName,
    destinationManagerName: managerName,
    notes:
      inspectionNotes ||
      (hasDisc
        ? `Received with variance: ${totalVarianceM.toFixed(1)}m. Manager sign-off completed.`
        : 'Destination Branch Manager verified physical stock and confirmed transfer receipt.'),
  };

  const confirmedDraft: StockTransferNote = {
    ...stn,
    status: 'confirmed_received',
    receivedDate: dateStr,
    receivedBy: managerName,
    destinationManagerConfirmed: true,
    destinationManagerName: managerName,
    destinationConfirmedDate: dateStr,
    destinationInspectionNotes:
      inspectionNotes || 'Destination physical stock verified & confirmed.',
    receivingManagerPin: receivingManagerPin ? '[VERIFIED]' : '',
    discrepancies: discrepancies || [],
    hasDiscrepancy: hasDisc,
    totalVarianceMeters: totalVarianceM,
    totalVarianceCost: totalVarianceC,
    timeline: [...(stn.timeline || []), timelineEvent],
  };

  return { confirmedDraft, totalVarianceM, totalVarianceC, hasDisc };
}

export function projectFabricStockFromBalances(
  fabrics: FabricItem[],
  touchedIds: Set<string>,
  stockBalances: StockBalance[],
  newBalances?: StockBalance[]
): { nextFabrics: FabricItem[]; changedFabrics: FabricItem[] } {
  const changedFabrics: FabricItem[] = [];
  const nextFabrics = fabrics.map((fab) => {
    if (!touchedIds.has(fab.id)) return fab;
    const fabBalances = stockBalances.filter((b) => b.fabricId === fab.id);
    const matchedNewBal = newBalances?.find((b) => b.fabricId === fab.id);
    const updated: FabricItem = {
      ...fab,
      ...(matchedNewBal ? { costPrice: matchedNewBal.avgUnitCost } : {}),
      stockByLocation:
        fabBalances.length > 0
          ? deriveLegacyStockByLocation(fab.id, fabBalances, fab.stockByLocation)
          : fab.stockByLocation,
    };
    changedFabrics.push(updated);
    return updated;
  });
  return { nextFabrics, changedFabrics };
}
