import { SupplierTransaction, SupplierTransactionLineItem, VendorReturn } from '../types';

export interface GroupedLedgerEntry extends SupplierTransaction {
  isConsolidated?: boolean;
  sourceTransactionIds: string[];
  resolvedLineItems: SupplierTransactionLineItem[];
  linkedReturn?: VendorReturn;
}

/**
 * Strips undefined properties deeply/shallowly so Firebase Firestore writes never throw
 * or violate strict serialization rules.
 */
export function stripUndefinedFields<T extends Record<string, any>>(obj: T): T {
  const result: Record<string, any> = {};
  Object.entries(obj).forEach(([k, v]) => {
    if (v === undefined) return;
    if (Array.isArray(v)) {
      result[k] = v.map((item) =>
        item && typeof item === 'object' && !Array.isArray(item) ? stripUndefinedFields(item) : item
      );
    } else if (v && typeof v === 'object' && !(v instanceof Date)) {
      result[k] = stripUndefinedFields(v);
    } else {
      result[k] = v;
    }
  });
  return result as T;
}

/**
 * Consolidates supplier ledger transactions into clean bill-wise entries:
 * - Already bill-wise entries (with lineItems or unique referenceNumber) stay as single entries.
 * - Legacy per-product rows sharing the same (supplierId, date, type, referenceNumber or CSV timestamp batch prefix)
 *   are rolled up into a single bill-wise expandable entry so the Vendor Ledger stays minimal & readable.
 */
export function groupSupplierLedgerTransactions(
  transactions: SupplierTransaction[],
  vendorReturns: VendorReturn[] = [],
  currency = 'Rs'
): GroupedLedgerEntry[] {
  const groups = new Map<string, SupplierTransaction[]>();

  transactions.forEach((tx) => {
    const cleanRef = (tx.referenceNumber || '').trim();
    // Group legacy CSV-split vouchers like PB-1234-1, PB-1234-2 or PAY-PB-1234-1, PAY-PB-1234-2
    // when no explicit shared reference was provided, or exact same referenceNumber + type + date + supplier
    const normalizedRef = cleanRef
      .replace(/^(PAY-)?(PB-\d{4})-\d+$/, '$1$2')
      .replace(/^(PAY-)?(PB-BULK-\d{4})-\d+$/, '$1$2');

    const groupKey = normalizedRef
      ? `${tx.supplierId}::${tx.type}::${tx.date}::${normalizedRef}`
      : `single::${tx.id}`;

    const list = groups.get(groupKey) || [];
    list.push(tx);
    groups.set(groupKey, list);
  });

  const grouped: GroupedLedgerEntry[] = [];

  groups.forEach((list) => {
    const first = list[0];
    const lineItems: SupplierTransactionLineItem[] = [];

    list.forEach((tx) => {
      if (tx.lineItems && tx.lineItems.length > 0) {
        lineItems.push(...tx.lineItems);
      } else if (tx.type === 'purchase_bill') {
        const parsed = parseSummaryToLineItem(tx);
        if (parsed) lineItems.push(parsed);
      }
    });

    const linkedReturn =
      first.type === 'debit_note'
        ? vendorReturns.find(
            (r) =>
              (first.vendorReturnId && r.id === first.vendorReturnId) ||
              (first.referenceNumber && r.debitNoteNumber === first.referenceNumber)
          )
        : undefined;

    if (linkedReturn && lineItems.length === 0 && linkedReturn.items?.length > 0) {
      linkedReturn.items.forEach((it) => {
        const unitCost = Number(
          it.unitCostPrice ??
            it.costPrice ??
            (it.metersOrUnits ? Number(it.totalDebitAmount || 0) / it.metersOrUnits : 0)
        );
        lineItems.push({
          fabricId: it.fabricId,
          fabricName: it.fabricName,
          fabricCode: it.fabricCode || it.fabricSku || '',
          quantity: it.metersOrUnits,
          unit: it.unit || 'm',
          unitCost,
          totalCost: Number(it.totalDebitAmount || 0),
          reason: it.returnReason,
        });
      });
    }

    const totalAmount = Number(list.reduce((sum, tx) => sum + Number(tx.amount || 0), 0).toFixed(2));
    const displayRef =
      list.length > 1 && first.referenceNumber
        ? first.referenceNumber
            .replace(/^(PAY-)?(PB-\d{4})-\d+$/, '$1$2')
            .replace(/^(PAY-)?(PB-BULK-\d{4})-\d+$/, '$1$2')
        : first.referenceNumber || first.id;

    let itemsSummary = first.itemsSummary || first.notes;
    if (list.length > 1) {
      if (first.type === 'purchase_bill') {
        const totalQty = lineItems.reduce((s, li) => s + Number(li.quantity || 0), 0);
        itemsSummary = `${list.length} products (${totalQty.toFixed(1).replace(/\.0$/, '')} units) • ${currency} ${totalAmount.toFixed(2)}`;
      } else if (first.type === 'payment_made') {
        itemsSummary = `Consolidated payment (${list.length} entries) for ${displayRef}`;
      }
    }

    grouped.push({
      ...first,
      referenceNumber: displayRef,
      amount: totalAmount,
      itemsSummary,
      isConsolidated: list.length > 1 || lineItems.length > 0 || Boolean(linkedReturn),
      sourceTransactionIds: list.map((t) => t.id),
      resolvedLineItems: lineItems,
      linkedReturn,
    });
  });

  return grouped;
}

function parseSummaryToLineItem(tx: SupplierTransaction): SupplierTransactionLineItem | null {
  const src = tx.itemsSummary || tx.notes || '';
  if (!src) return null;
  // Pattern: "100m Mulberry Silk (MS-01) @ Rs250/m" or "10m Silk (CODE)"
  const match = src.match(/([\d.]+)\s*(?:m|pcs|yds|yards|pieces|units|kg|kgs|rolls)?\s+(.+?)\s*\(([^)]+)\)(?:\s*@\s*[^\d]*([\d.]+))?/i);
  if (match) {
    const qty = parseFloat(match[1]) || 1;
    const name = match[2].trim();
    const code = match[3].trim();
    const unitCost = match[4] ? parseFloat(match[4]) : Number((tx.amount / qty).toFixed(2));
    return {
      fabricName: name,
      fabricCode: code,
      quantity: qty,
      unitCost,
      totalCost: Number(tx.amount || qty * unitCost),
    };
  }
  return {
    fabricName: src.slice(0, 60),
    fabricCode: tx.referenceNumber || '-',
    quantity: 1,
    unitCost: Number(tx.amount || 0),
    totalCost: Number(tx.amount || 0),
  };
}
