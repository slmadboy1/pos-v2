import {
  Customer,
  Supplier,
  SupplierTransaction,
  SupplierTransactionLineItem,
  VendorReturn,
} from '../types';

export interface GroupedLedgerEntry extends SupplierTransaction {
  sourceTransactionIds: string[];
  resolvedLineItems: SupplierTransactionLineItem[];
  linkedReturn?: VendorReturn;
}

export function stripUndefinedFields<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedFields(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    const cleaned: Record<string, unknown> = {};
    Object.entries(value as Record<string, unknown>).forEach(([key, val]) => {
      if (val !== undefined) {
        cleaned[key] = stripUndefinedFields(val);
      }
    });
    return cleaned as T;
  }
  return value;
}

function parseLineItemsFromSummary(
  itemsSummary: string | undefined,
  fallbackAmount: number,
  currencySymbol: string
): SupplierTransactionLineItem[] {
  if (!itemsSummary || !itemsSummary.trim()) return [];
  const escapedSym = currencySymbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = itemsSummary
    .split(/[;,]/)
    .map((p) => p.trim())
    .filter(Boolean);

  const items: SupplierTransactionLineItem[] = [];
  for (const part of parts) {
    // Pattern e.g. "10m Banarasi Silk (BS-01) @ Rs250/m" or "5 pcs Silk Saree (SS-1) @ 120"
    const match = part.match(
      new RegExp(
        `^([0-9]+(?:\\.[0-9]+)?)\\s*(?:m|meters|meter|pcs|pieces|piece|yards|yard|kg|rolls|roll)?\\s+(.+?)(?:\\s*\\(([^)]+)\\))?(?:\\s*@\\s*(?:${escapedSym}|Rs\\.?|\\$|€|£|LKR)?\\s*([0-9]+(?:\\.[0-9]+)?)(?:\\/[a-zA-Z]+)?)?$`,
        'i'
      )
    );
    if (match) {
      const qty = Math.max(0.01, parseFloat(match[1]) || 1);
      const fabricName = (match[2] || '').trim() || 'Item';
      const fabricCode = (match[3] || '').trim();
      const parsedUnitCost = match[4] ? parseFloat(match[4]) : NaN;
      const unitCost = Number.isFinite(parsedUnitCost)
        ? parsedUnitCost
        : Number(((parts.length === 1 ? fallbackAmount : 0) / qty).toFixed(2));
      items.push({
        fabricName,
        fabricCode,
        quantity: qty,
        unitCost,
        totalCost: Number((qty * unitCost).toFixed(2)),
      });
    }
  }
  return items;
}

export function groupSupplierLedgerTransactions(
  supplierTransactions: SupplierTransaction[],
  vendorReturns: VendorReturn[] = [],
  currencySymbol = 'Rs'
): GroupedLedgerEntry[] {
  const resolveLinkedReturn = (tx: SupplierTransaction): VendorReturn | undefined => {
    if (tx.vendorReturnId) {
      const byId = vendorReturns.find((vr) => vr.id === tx.vendorReturnId);
      if (byId) return byId;
    }
    if (tx.type === 'debit_note' && tx.referenceNumber) {
      return vendorReturns.find(
        (vr) =>
          vr.debitNoteNumber === tx.referenceNumber || vr.returnNumber === tx.referenceNumber
      );
    }
    return undefined;
  };

  const resolveItemsForTx = (
    tx: SupplierTransaction,
    linkedReturn?: VendorReturn
  ): SupplierTransactionLineItem[] => {
    if (tx.lineItems && tx.lineItems.length > 0) {
      return tx.lineItems;
    }
    if (linkedReturn && linkedReturn.items && linkedReturn.items.length > 0) {
      return linkedReturn.items.map((it) => ({
        fabricId: it.fabricId,
        fabricName: it.fabricName,
        fabricCode: it.fabricCode,
        quantity: it.metersOrUnits,
        unit: it.unit,
        unitCost: it.unitCostPrice,
        totalCost: it.totalDebitAmount,
        reason: it.returnReason,
      }));
    }
    if (tx.type === 'purchase_bill' && tx.itemsSummary) {
      return parseLineItemsFromSummary(tx.itemsSummary, tx.amount || 0, currencySymbol);
    }
    return [];
  };

  const buckets = new Map<string, SupplierTransaction[]>();
  const batchPrefixCount = new Map<string, number>();

  for (const tx of supplierTransactions) {
    if (tx.type === 'purchase_bill' && tx.referenceNumber) {
      const batchMatch = tx.referenceNumber.match(/^(.+)-(\d+)$/);
      if (batchMatch) {
        const prefixKey = `${tx.supplierId}::${tx.date}::${batchMatch[1]}`;
        batchPrefixCount.set(prefixKey, (batchPrefixCount.get(prefixKey) || 0) + 1);
      }
    }
  }

  for (const tx of supplierTransactions) {
    let groupKey = `single::${tx.id}`;
    if (tx.type === 'purchase_bill' && tx.referenceNumber) {
      const batchMatch = tx.referenceNumber.match(/^(.+)-(\d+)$/);
      if (batchMatch) {
        const prefixKey = `${tx.supplierId}::${tx.date}::${batchMatch[1]}`;
        if ((batchPrefixCount.get(prefixKey) || 0) > 1) {
          groupKey = `batch::${prefixKey}`;
        }
      }
    }
    const existing = buckets.get(groupKey) || [];
    existing.push(tx);
    buckets.set(groupKey, existing);
  }

  const result: GroupedLedgerEntry[] = [];
  for (const [key, group] of buckets.entries()) {
    if (group.length === 1 && !key.startsWith('batch::')) {
      const tx = group[0];
      const linkedReturn = resolveLinkedReturn(tx);
      result.push({
        ...tx,
        sourceTransactionIds: [tx.id],
        resolvedLineItems: resolveItemsForTx(tx, linkedReturn),
        linkedReturn,
      });
    } else {
      const first = group[0];
      const batchPrefix = key.split('::').slice(3).join('::');
      const totalAmount = Number(
        group.reduce((sum, item) => sum + Number(item.amount || 0), 0).toFixed(2)
      );
      const mergedLineItems: SupplierTransactionLineItem[] = [];
      group.forEach((item) => {
        const lr = resolveLinkedReturn(item);
        mergedLineItems.push(...resolveItemsForTx(item, lr));
      });
      const summaryParts = group
        .map((item) => item.itemsSummary || item.notes)
        .filter(Boolean);
      result.push({
        ...first,
        id: first.id,
        referenceNumber: batchPrefix || first.referenceNumber,
        amount: totalAmount,
        itemsSummary:
          mergedLineItems.length > 0
            ? `${mergedLineItems.length} items (${mergedLineItems
                .slice(0, 3)
                .map((i) => i.fabricName)
                .join(', ')}${mergedLineItems.length > 3 ? '...' : ''})`
            : summaryParts.join(' | '),
        sourceTransactionIds: group.map((g) => g.id),
        resolvedLineItems: mergedLineItems,
      });
    }
  }

  return result.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

export interface VendorLedgerSummaryRow {
  id: string;
  date: string;
  referenceNumber: string;
  type: SupplierTransaction['type'];
  typeLabel: string;
  paymentMethodLabel: string;
  particulars: string;
  purchaseAmount: number;
  creditOrPaidAmount: number;
  runningBalance: number;
}

export interface VendorLedgerStatement {
  supplier: Supplier;
  fromDate: string;
  toDate: string;
  openingBalance: number;
  closingBalance: number;
  currentBalance: number;
  periodPurchases: number;
  periodPayments: number;
  periodReturns: number;
  rows: VendorLedgerSummaryRow[];
}

function getTxSignedDelta(tx: SupplierTransaction): number {
  const amt = Math.max(0, Number(tx.amount || 0));
  if (tx.type === 'purchase_bill' || tx.type === 'cheque_bounce_reversal') return amt;
  return -amt; // 'payment_made' or 'debit_note' reduces payable
}

function normalizeDateStr(raw?: string): string {
  if (!raw) return '';
  return raw.trim().slice(0, 10);
}

/**
 * Builds a concise summary-only vendor statement (without product line-item breakdowns)
 * for a requested [fromDate, toDate] range.
 * Always computes Opening Balance as of `fromDate` (inclusive of any prior ledger transactions
 * and historical carry-over offset so running balance reconciles accurately through `toDate` and today).
 */
export function computeVendorLedgerStatement(
  supplier: Supplier,
  transactions: SupplierTransaction[],
  fromDate: string,
  toDate: string
): VendorLedgerStatement {
  const safeFrom = normalizeDateStr(fromDate) || '1970-01-01';
  const safeTo = normalizeDateStr(toDate) || new Date().toISOString().slice(0, 10);

  const supplierTxs = transactions
    .filter((tx) => tx.supplierId === supplier.id)
    .slice()
    .sort((a, b) => {
      const da = normalizeDateStr(a.date);
      const db = normalizeDateStr(b.date);
      if (da !== db) return da.localeCompare(db);
      return a.id.localeCompare(b.id);
    });

  // Preserve exact reconciliation with supplier.outstandingPayable even if legacy opening balance existed
  const allTxNet = supplierTxs.reduce((sum, tx) => sum + getTxSignedDelta(tx), 0);
  const currentBalance = Number(Number(supplier.outstandingPayable ?? allTxNet).toFixed(2));
  const historicalCarryOffset = Number((currentBalance - allTxNet).toFixed(2));

  const priorNet = supplierTxs
    .filter((tx) => normalizeDateStr(tx.date) < safeFrom)
    .reduce((sum, tx) => sum + getTxSignedDelta(tx), 0);

  const openingBalance = Number((historicalCarryOffset + priorNet).toFixed(2));

  const periodTxs = supplierTxs.filter((tx) => {
    const d = normalizeDateStr(tx.date);
    return d >= safeFrom && d <= safeTo;
  });

  let runningBalance = openingBalance;
  let periodPurchases = 0;
  let periodPayments = 0;
  let periodReturns = 0;

  const rows: VendorLedgerSummaryRow[] = periodTxs.map((tx) => {
    const amt = Math.max(0, Number(tx.amount || 0));
    const isBill = tx.type === 'purchase_bill';
    const isReturn = tx.type === 'debit_note';
    const isBounceReversal = tx.type === 'cheque_bounce_reversal';
    runningBalance = Number((runningBalance + getTxSignedDelta(tx)).toFixed(2));

    if (isBill) periodPurchases = Number((periodPurchases + amt).toFixed(2));
    else if (isReturn) periodReturns = Number((periodReturns + amt).toFixed(2));
    else if (isBounceReversal) periodPayments = Math.max(0, Number((periodPayments - amt).toFixed(2)));
    else periodPayments = Number((periodPayments + amt).toFixed(2));

    const typeLabel = isBill
      ? 'Purchase Bill'
      : isReturn
      ? 'Debit Note / RTV'
      : isBounceReversal
      ? 'Cheque Bounced (+Payable)'
      : 'Payment Settled';

    const paymentMethodLabel = tx.paymentMethod
      ? tx.paymentMethod.replace(/_/g, ' ').toUpperCase()
      : isBill
      ? 'CREDIT'
      : 'SETTLEMENT';

    // Concise summary note without product line-item details
    const briefParticulars =
      (tx.notes && tx.notes.trim()) ||
      (isBill
        ? `Bill Ref: ${tx.referenceNumber || tx.id}`
        : isReturn
        ? `Return Ref: ${tx.referenceNumber || tx.id}`
        : isBounceReversal
        ? `Bounced Cheque Reversal Ref: ${tx.referenceNumber || tx.id}`
        : `Payment Ref: ${tx.referenceNumber || tx.id}`);

    return {
      id: tx.id,
      date: normalizeDateStr(tx.date),
      referenceNumber: tx.referenceNumber || tx.id,
      type: tx.type,
      typeLabel,
      paymentMethodLabel,
      particulars: briefParticulars,
      purchaseAmount: isBill || isBounceReversal ? amt : 0,
      creditOrPaidAmount: isBill || isBounceReversal ? 0 : amt,
      runningBalance,
    };
  });

  return {
    supplier,
    fromDate: safeFrom,
    toDate: safeTo,
    openingBalance,
    closingBalance: runningBalance,
    currentBalance,
    periodPurchases,
    periodPayments,
    periodReturns,
    rows,
  };
}

/**
 * Checks whether a customer (including Quick Loyalty walk-in registrations) already exists
 * in the Vendor directory under category 'Customer' (matching normalized phone digits or ID reference).
 * Returns a new Supplier payload if creation is needed, or null if already linked.
 */
export function buildCustomerVendorPayloadIfMissing(
  customer: Pick<Customer, 'id' | 'name' | 'phone' | 'email' | 'city'>,
  existingSuppliers: Supplier[],
  branchName?: string
): Omit<Supplier, 'id' | 'totalPurchases' | 'paidAmount' | 'outstandingPayable'> | null {
  const rawPhone = (customer.phone || '').trim();
  const cleanDigits = rawPhone.replace(/\D/g, '');
  const cleanName = (customer.name || '').trim().toLowerCase();

  const alreadyExists = existingSuppliers.some((s) => {
    if (s.category !== 'Customer') return false;
    if (s.notes && s.notes.includes(`Linked POS Customer ID: ${customer.id}`)) return true;
    const supDigits = (s.phone || '').replace(/\D/g, '');
    const cleanCore = cleanDigits.replace(/^0+/, '');
    const supCore = supDigits.replace(/^0+/, '');
    if (cleanCore.length >= 7 && supCore.length >= 7) {
      return (
        supCore === cleanCore ||
        supCore.endsWith(cleanCore) ||
        cleanCore.endsWith(supCore)
      );
    }
    if (rawPhone && s.phone?.trim().toLowerCase() === rawPhone.toLowerCase()) return true;
    if (!rawPhone && cleanName && s.name.trim().toLowerCase() === cleanName) return true;
    return false;
  });

  if (alreadyExists) return null;

  const resolvedName = customer.name?.trim() || (rawPhone ? `Customer (${rawPhone.slice(-4)})` : 'Walk-in Customer');

  return {
    name: resolvedName,
    companyName: 'Customer Account',
    category: 'Customer',
    contactPerson: resolvedName,
    phone: rawPhone,
    email: customer.email || '',
    city: customer.city || branchName || 'Retail Branch',
    address: branchName ? `Quick Loyalty Registration (${branchName})` : 'Quick Loyalty Registration',
    paymentTermsDays: 0,
    notes: `Linked POS Customer ID: ${customer.id}`,
  };
}
