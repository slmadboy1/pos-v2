import {
  GoodsReceivedNote,
  InwardPurchaseOrder,
  Location,
  VendorReturn,
} from '../types';

export function buildDraftGrnRecord(params: {
  grnData: Omit<GoodsReceivedNote, 'id' | 'grnNumber' | 'date'>;
  grnPrefix?: string;
  existingGrnCount: number;
  now?: Date;
}): GoodsReceivedNote {
  const { grnData, grnPrefix = 'GRN-', existingGrnCount, now = new Date() } = params;
  const yr = now.getFullYear();
  const grnNumber = `${grnPrefix}${yr}-${String(existingGrnCount + 1).padStart(3, '0')}`;
  const dateStr = now.toISOString().slice(0, 10);

  return {
    ...grnData,
    id: `grn_${now.getTime()}`,
    grnNumber,
    date: dateStr,
  };
}

export function buildShortageRtvFromGrn(params: {
  grnData: Omit<GoodsReceivedNote, 'id' | 'grnNumber' | 'date'>;
  grnNumber: string;
  locations: Location[];
  actorName: string;
}): Omit<VendorReturn, 'id' | 'returnNumber' | 'debitNoteNumber' | 'date'> | null {
  const { grnData, grnNumber, locations, actorName } = params;
  const shortageItems = (grnData.items || []).filter((i) => i.shortageMeters > 0);
  if (shortageItems.length === 0) return null;

  const totalShortageAmt = shortageItems.reduce(
    (s, i) => s + i.shortageMeters * i.unitCostRate,
    0
  );

  return {
    supplierId: grnData.supplierId,
    supplierName: grnData.supplierName,
    locationId: grnData.locationId,
    locationName: locations.find((l) => l.id === grnData.locationId)?.name || 'Showroom',
    purchaseOrderId: grnData.poNumber,
    originalBillNumber: grnData.vendorInvoiceNumber,
    items: shortageItems.map((si) => ({
      fabricId: si.fabricIdTarget || `fab_shortage_${Date.now()}`,
      fabricName: si.fabricName,
      fabricCode: 'SHORTAGE',
      category: 'Inspection Discrepancy',
      metersOrUnits: si.shortageMeters,
      unit: 'meters',
      costPrice: si.unitCostRate,
      returnReason: 'short_shipment',
      reasonNotes: `Short delivery recorded on ${grnNumber}: billed ${si.billedMeters}m vs received ${si.actualMetersReceived}m`,
      totalDebitAmount: si.shortageMeters * si.unitCostRate,
    })),
    subtotal: totalShortageAmt,
    taxAdjustment: 0,
    totalDebitAmount: totalShortageAmt,
    status: 'acknowledged_by_vendor',
    settlementType: 'debit_note_payable_deduction',
    notes: `Auto-generated RTV Debit Note from Goods Received Note ${grnNumber} against vendor bill ${grnData.vendorInvoiceNumber || 'N/A'}`,
    createdBy: actorName,
  };
}

export function computePoAfterGrnReceipt(
  po: InwardPurchaseOrder,
  grnItems: GoodsReceivedNote['items']
): InwardPurchaseOrder {
  const updatedPoItems = po.items.map((pi) => {
    const matchGrn = grnItems.find(
      (gi) =>
        gi.poItemId === pi.id ||
        (gi.fabricIdTarget && gi.fabricIdTarget === pi.fabricId) ||
        (gi.fabricCode && gi.fabricCode === pi.fabricCode)
    );
    if (!matchGrn) return pi;
    return {
      ...pi,
      receivedMeters: Number(
        ((pi.receivedMeters || 0) + (matchGrn.actualMetersReceived || 0)).toFixed(4)
      ),
    };
  });
  const totalOrdered = updatedPoItems.reduce((s, i) => s + i.orderedMeters, 0);
  const totalReceived = updatedPoItems.reduce((s, i) => s + (i.receivedMeters || 0), 0);
  const nextStatus: InwardPurchaseOrder['status'] =
    totalReceived >= totalOrdered ? 'fully_received' : 'partially_received';
  return { ...po, items: updatedPoItems, status: nextStatus };
}
