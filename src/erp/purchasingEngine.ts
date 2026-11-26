import {
  GoodsReceivedNote,
  GoodsReceivedNoteItem,
  InwardPurchaseOrder,
  PaymentAllocation,
  PurchaseOrder,
  RfqRecord,
  SupplierInvoice,
  SupplierInvoiceLine,
  SupplierQuotation,
} from '../types';

function roundMoney(val: number): number {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

function roundQty(val: number): number {
  return Math.round((Number(val || 0) + Number.EPSILON) * 10000) / 10000;
}

/**
 * Unifies legacy PurchaseOrder records into InwardPurchaseOrder shape so there is ONE single purchasing workflow.
 */
export function normalizeLegacyPurchaseOrders(
  inwardPos: InwardPurchaseOrder[],
  legacyPos: PurchaseOrder[]
): InwardPurchaseOrder[] {
  const seen = new Set(inwardPos.map((p) => p.poNumber));
  const merged = [...inwardPos];
  for (const legacy of legacyPos) {
    if (!legacy || seen.has(legacy.poNumber)) continue;
    const mappedStatus: InwardPurchaseOrder['status'] =
      legacy.status === 'received_full'
        ? 'fully_received'
        : legacy.status === 'received_partial'
        ? 'partially_received'
        : legacy.status === 'ordered'
        ? 'issued'
        : 'draft';
    merged.push({
      id: legacy.id,
      poNumber: legacy.poNumber,
      supplierId: `sup_legacy_${(legacy.supplierName || 'vendor').toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      supplierName: legacy.supplierName,
      locationId: legacy.locationId || 'loc_main',
      date: legacy.orderDate,
      expectedDeliveryDate: legacy.expectedDate,
      items: (legacy.items || []).map((it, idx) => ({
        id: `lpoi_${legacy.id}_${idx}`,
        fabricId: it.fabricId,
        fabricName: it.fabricName,
        fabricCode: it.fabricCode,
        barcode: it.barcode,
        category: 'Fabric',
        orderedMeters: Number(it.orderedQuantity ?? it.quantity ?? 0),
        receivedMeters: Number(it.receivedQuantity ?? (legacy.status === 'received_full' ? it.quantity : 0)),
        unitCostRate: Number(it.unitCostPrice ?? it.costPrice ?? 0),
        taxPercent: 0,
        lineTotal: Number(it.total || 0),
      })),
      subtotal: Number(legacy.totalAmount || 0),
      taxTotal: 0,
      grandTotal: Number(legacy.totalAmount || 0),
      status: mappedStatus,
      createdBy: legacy.contactPerson || 'Purchasing',
    });
  }
  return merged;
}

/**
 * Builds pre-populated GRN line items directly from an InwardPurchaseOrder's remaining unreceived balances
 * (fixes the empty grnItems UI bug and enables accurate partial receiving).
 */
export function buildGrnItemsFromPo(po: InwardPurchaseOrder): GoodsReceivedNoteItem[] {
  return (po.items || [])
    .map((poi, idx) => {
      const ordered = roundQty(poi.orderedMeters || 0);
      const alreadyReceived = roundQty(poi.receivedMeters || 0);
      const remaining = Math.max(0, roundQty(ordered - alreadyReceived));
      const rate = roundMoney(poi.unitCostRate || 0);
      return {
        id: `grni_${po.id}_${idx}_${Date.now()}`,
        poItemId: poi.id,
        fabricId: poi.fabricId,
        fabricIdTarget: poi.fabricId,
        fabricName: poi.fabricName,
        fabricCode: poi.fabricCode,
        barcode: poi.barcode,
        billedMeters: remaining,
        actualMetersReceived: remaining,
        shortageMeters: 0,
        rejectedMeters: 0,
        acceptedMeters: remaining,
        orderedQuantity: ordered,
        receivedQuantity: remaining,
        acceptedQuantity: remaining,
        unitCostRate: rate,
        unitCostPrice: rate,
        lineAcceptedAmount: roundMoney(remaining * rate),
      };
    })
    .filter((item) => item.billedMeters > 0 || item.orderedQuantity === 0);
}

/**
 * Converts an accepted SupplierQuotation (optionally tied to an RFQ) into an InwardPurchaseOrder draft payload.
 */
export function buildPoFromQuotation(params: {
  quotation: SupplierQuotation;
  rfq?: RfqRecord;
  createdBy: string;
}): Omit<InwardPurchaseOrder, 'id' | 'poNumber' | 'date'> {
  const { quotation, rfq, createdBy } = params;
  return {
    supplierId: quotation.supplierId,
    supplierName: quotation.supplierName,
    locationId: quotation.branchId || rfq?.branchId || 'loc_main',
    expectedDeliveryDate: quotation.validUntil,
    status: 'issued',
    items: quotation.items.map((qi, idx) => ({
      id: `poi_q_${idx}`,
      fabricId: qi.fabricId,
      fabricName: qi.fabricName,
      fabricCode: qi.fabricCode,
      category: 'Fabric',
      orderedMeters: qi.quotedQty,
      receivedMeters: 0,
      unitCostRate: qi.quotedUnitPrice,
      taxPercent: qi.taxPercent,
      lineTotal: qi.lineTotal,
    })),
    subtotal: quotation.subtotal,
    taxTotal: quotation.taxTotal,
    grandTotal: quotation.grandTotal,
    totalOrderedMeters: quotation.items.reduce((s, i) => s + Number(i.quotedQty || 0), 0),
    totalEstimatedCost: quotation.grandTotal,
    notes: `Converted from Supplier Quotation ${quotation.quotationNumber}${rfq ? ` (RFQ ${rfq.rfqNumber})` : ''}`,
    createdBy,
  };
}

export interface ThreeWayMatchResult {
  status: 'matched' | 'variance_hold';
  varianceAmount: number;
  issues: string[];
}

/**
 * Performs 3-Way Matching across PO, GRN accepted quantities, and Supplier Bill amounts.
 */
export function evaluateThreeWayMatch(params: {
  po?: InwardPurchaseOrder;
  grn?: GoodsReceivedNote;
  invoiceLines: SupplierInvoiceLine[];
  toleranceAmount?: number;
}): ThreeWayMatchResult {
  const { po, grn, invoiceLines, toleranceAmount = 1.0 } = params;
  const issues: string[] = [];
  let totalVariance = 0;

  for (const line of invoiceLines) {
    const grnMatch = grn?.items?.find(
      (gi) =>
        (line.grnItemId && gi.id === line.grnItemId) ||
        (line.fabricId && (gi.fabricIdTarget === line.fabricId || gi.fabricId === line.fabricId)) ||
        (line.fabricCode && gi.fabricCode === line.fabricCode)
    );
    const poMatch = po?.items?.find(
      (pi) =>
        (line.poItemId && pi.id === line.poItemId) ||
        (line.fabricId && pi.fabricId === line.fabricId) ||
        (line.fabricCode && pi.fabricCode === line.fabricCode)
    );

    if (grn && !grnMatch) {
      issues.push(`Billed item "${line.fabricName}" was not found on GRN ${grn.grnNumber}.`);
    } else if (grnMatch) {
      const accepted = Number(grnMatch.acceptedMeters ?? grnMatch.acceptedQuantity ?? 0);
      if (line.billedQty > accepted + 0.001) {
        const excess = roundQty(line.billedQty - accepted);
        totalVariance = roundMoney(totalVariance + excess * line.billedUnitCost);
        issues.push(
          `${line.fabricName}: Billed qty (${line.billedQty}) exceeds GRN accepted qty (${accepted}).`
        );
      }
    }

    if (poMatch) {
      const poRate = Number(poMatch.unitCostRate || 0);
      if (Math.abs(line.billedUnitCost - poRate) > 0.01) {
        const priceDiff = roundMoney((line.billedUnitCost - poRate) * line.billedQty);
        totalVariance = roundMoney(totalVariance + Math.abs(priceDiff));
        issues.push(
          `${line.fabricName}: Invoice unit cost (${line.billedUnitCost.toFixed(2)}) differs from PO rate (${poRate.toFixed(2)}).`
        );
      }
    }
  }

  return {
    status: issues.length === 0 || totalVariance <= toleranceAmount ? 'matched' : 'variance_hold',
    varianceAmount: roundMoney(totalVariance),
    issues,
  };
}

/**
 * Allocates a vendor payment across one or more open SupplierInvoices cleanly without overpayment.
 */
export function allocatePaymentAcrossSupplierInvoices(params: {
  paymentTransactionId: string;
  supplierId: string;
  paymentAmount: number;
  invoices: SupplierInvoice[];
  preferredInvoiceIds?: string[];
  allocatedDate: string;
  createdBy: string;
}): {
  updatedInvoices: SupplierInvoice[];
  allocations: PaymentAllocation[];
  unappliedCreditAmount: number;
} {
  let remaining = roundMoney(params.paymentAmount);
  const openInvoices = params.invoices
    .filter(
      (inv) =>
        inv.supplierId === params.supplierId &&
        inv.status !== 'voided' &&
        inv.status !== 'paid' &&
        inv.balanceDue > 0
    )
    .sort((a, b) => {
      if (params.preferredInvoiceIds?.length) {
        const aPref = params.preferredInvoiceIds.includes(a.id) ? 0 : 1;
        const bPref = params.preferredInvoiceIds.includes(b.id) ? 0 : 1;
        if (aPref !== bPref) return aPref - bPref;
      }
      return a.dueDate.localeCompare(b.dueDate);
    });

  const allocations: PaymentAllocation[] = [];
  const updatedById = new Map<string, SupplierInvoice>();

  for (const inv of openInvoices) {
    if (remaining <= 0.001) break;
    const applyAmt = roundMoney(Math.min(remaining, inv.balanceDue));
    if (applyAmt <= 0) continue;

    remaining = roundMoney(remaining - applyAmt);
    const nextPaid = roundMoney(inv.paidAmount + applyAmt);
    const nextDue = roundMoney(Math.max(0, inv.grandTotal - nextPaid));
    const nextStatus: SupplierInvoice['status'] =
      nextDue <= 0.01 ? 'paid' : 'partially_paid';

    updatedById.set(inv.id, {
      ...inv,
      paidAmount: nextPaid,
      balanceDue: nextDue,
      status: nextStatus,
    });

    allocations.push({
      id: `palloc_${params.paymentTransactionId}_${inv.id}`,
      paymentTransactionId: params.paymentTransactionId,
      supplierInvoiceId: inv.id,
      supplierId: params.supplierId,
      allocatedAmount: applyAmt,
      allocatedDate: params.allocatedDate,
      createdBy: params.createdBy,
    });
  }

  const updatedInvoices = params.invoices.map((inv) => updatedById.get(inv.id) || inv);
  return {
    updatedInvoices,
    allocations,
    unappliedCreditAmount: remaining,
  };
}
