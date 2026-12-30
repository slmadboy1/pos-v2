import {
  Customer,
  CustomerCreditAccount,
  CustomerCreditTransaction,
  FabricItem,
  InwardPurchaseOrder,
  ReturnExchangeRecord,
  SaleTransaction,
  Supplier,
  SupplierTransaction,
  SupplierTransactionLineItem,
  VendorReturn,
} from '../types';
import { SupplierInvoice } from '../types/erp';

export interface GroupedLedgerEntry extends SupplierTransaction {
  sourceTransactionIds: string[];
  resolvedLineItems: SupplierTransactionLineItem[];
  linkedReturn?: VendorReturn;
  linkedInvoice?: SupplierInvoice;
  runningBalance?: number;
}

export interface VendorLedgerFallbackSources {
  suppliers?: Supplier[];
  supplierInvoices?: SupplierInvoice[];
  inwardPurchaseOrders?: InwardPurchaseOrder[];
  fabrics?: FabricItem[];
}

export function safeParseArray<T>(val: unknown): T[] {
  if (Array.isArray(val)) return val as T[];
  if (typeof val === 'string' && val.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function safeParseObject<T extends Record<string, any>>(val: unknown, fallback: T): T {
  if (val && typeof val === 'object' && !Array.isArray(val)) return val as T;
  if (typeof val === 'string' && val.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(val);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as T;
      }
    } catch {
      return fallback;
    }
  }
  return fallback;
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
  currencySymbol = 'Rs',
  fallbackSources?: VendorLedgerFallbackSources
): GroupedLedgerEntry[] {
  const suppliersById = new Map<string, Supplier>();
  (fallbackSources?.suppliers || []).forEach((s) => {
    if (s?.id) suppliersById.set(s.id, s);
  });

  const invoicesByRef = new Map<string, SupplierInvoice>();
  (fallbackSources?.supplierInvoices || []).forEach((inv) => {
    if (!inv) return;
    [inv.supplierBillNumber, inv.invoiceNumber, inv.poNumber].forEach((ref) => {
      const norm = String(ref || '').trim().toLowerCase();
      if (norm) invoicesByRef.set(norm, inv);
    });
  });

  const posByRef = new Map<string, InwardPurchaseOrder>();
  (fallbackSources?.inwardPurchaseOrders || []).forEach((po) => {
    const norm = String(po?.poNumber || '').trim().toLowerCase();
    if (norm) posByRef.set(norm, po);
  });

  const fabricsByBillRef = new Map<string, FabricItem[]>();
  (fallbackSources?.fabrics || []).forEach((f) => {
    const norm = String(f?.purchaseBillRef || '').trim().toLowerCase();
    if (!norm) return;
    const arr = fabricsByBillRef.get(norm) || [];
    arr.push(f);
    fabricsByBillRef.set(norm, arr);
  });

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

  const resolveLinkedInvoice = (tx: SupplierTransaction): SupplierInvoice | undefined => {
    const refNorm = String(tx.referenceNumber || '').trim().toLowerCase();
    if (!refNorm) return undefined;
    return invoicesByRef.get(refNorm);
  };

  const resolveItemsForTx = (
    tx: SupplierTransaction,
    linkedReturn?: VendorReturn,
    linkedInvoice?: SupplierInvoice
  ): SupplierTransactionLineItem[] => {
    const explicitLines = safeParseArray<SupplierTransactionLineItem>(tx.lineItems);
    if (explicitLines.length > 0) {
      return explicitLines;
    }
    if (linkedReturn && linkedReturn.items && linkedReturn.items.length > 0) {
      return linkedReturn.items.map((it) => ({
        fabricId: it.fabricId,
        fabricName: it.fabricName,
        fabricCode: it.fabricCode,
        quantity: Number(it.metersOrUnits || 0),
        unit: it.unit,
        unitCost: Number(it.unitCostPrice || 0),
        totalCost: Number(it.totalDebitAmount || 0),
        reason: it.returnReason,
      }));
    }
    const invoiceLines = linkedInvoice ? safeParseArray<any>(linkedInvoice.lines) : [];
    if (invoiceLines.length > 0) {
      return invoiceLines.map((ln) => {
        const qty = Number(ln.billedQty ?? ln.grnAcceptedQty ?? ln.quantity ?? 0);
        const unitCost = Number(ln.billedUnitCost ?? ln.poUnitCost ?? ln.unitCost ?? 0);
        return {
          fabricId: ln.fabricId,
          fabricName: ln.fabricName || 'Item',
          fabricCode: ln.fabricCode || '',
          quantity: qty,
          unitCost,
          totalCost: Number(ln.lineTotal ?? qty * unitCost),
        };
      });
    }
    const refNorm = String(tx.referenceNumber || '').trim().toLowerCase();
    if (tx.type === 'purchase_bill' && refNorm) {
      const matchedPo = posByRef.get(refNorm);
      const poItems = matchedPo ? safeParseArray<any>(matchedPo.items) : [];
      if (poItems.length > 0) {
        return poItems.map((it) => {
          const qty = Number(it.receivedMeters ?? it.orderedMeters ?? it.quantity ?? 0);
          const unitCost = Number(it.unitCostRate ?? it.unitCost ?? 0);
          return {
            fabricId: it.fabricId,
            fabricName: it.fabricName || 'Item',
            fabricCode: it.fabricCode || '',
            quantity: qty,
            unitCost,
            totalCost: Number(it.lineTotal ?? qty * unitCost),
          };
        });
      }
      const matchedFabrics = (fabricsByBillRef.get(refNorm) || []).filter(
        (f) => !tx.supplierId || !f.supplierId || f.supplierId === tx.supplierId
      );
      if (matchedFabrics.length > 0) {
        return matchedFabrics.map((f) => {
          const stockQty = Object.values(f.stockByLocation || {}).reduce(
            (sum, q) => sum + Number(q || 0),
            0
          );
          const unitCost = Number(f.costPrice || 0);
          return {
            fabricId: f.id,
            fabricName: f.name || 'Product',
            fabricCode: f.code || '',
            quantity: Number(stockQty.toFixed(2)),
            unit: f.unit || '',
            unitCost,
            totalCost: Number((stockQty * unitCost).toFixed(2)),
            reason: 'Matched via bill ref',
          };
        });
      }
    }
    if (tx.type === 'purchase_bill' && tx.itemsSummary) {
      return parseLineItemsFromSummary(tx.itemsSummary, Number(tx.amount || 0), currencySymbol);
    }
    return [];
  };

  const buildSummaryFallback = (
    items: SupplierTransactionLineItem[],
    existingSummary?: string
  ): string | undefined => {
    if (existingSummary && existingSummary.trim()) return existingSummary;
    if (items.length === 0) return existingSummary;
    return `${items.length} item${items.length === 1 ? '' : 's'} (${items
      .slice(0, 3)
      .map((i) => i.fabricName)
      .join(', ')}${items.length > 3 ? '...' : ''})`;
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
      const linkedInvoice = resolveLinkedInvoice(tx);
      const resolvedLineItems = resolveItemsForTx(tx, linkedReturn, linkedInvoice);
      const resolvedSupplierName =
        (tx.supplierName && tx.supplierName.trim()) ||
        suppliersById.get(tx.supplierId)?.name ||
        linkedInvoice?.supplierName ||
        linkedReturn?.supplierName ||
        '';
      result.push({
        ...tx,
        supplierName: resolvedSupplierName,
        amount: Number(tx.amount || 0),
        itemsSummary: buildSummaryFallback(resolvedLineItems, tx.itemsSummary),
        sourceTransactionIds: [tx.id],
        resolvedLineItems,
        linkedReturn,
        linkedInvoice,
      });
    } else {
      const first = group[0];
      const batchPrefix = key.split('::').slice(3).join('::');
      const totalAmount = Number(
        group.reduce((sum, item) => sum + Number(item.amount || 0), 0).toFixed(2)
      );
      const mergedLineItems: SupplierTransactionLineItem[] = [];
      let linkedInvoice: SupplierInvoice | undefined;
      group.forEach((item) => {
        const lr = resolveLinkedReturn(item);
        const li = resolveLinkedInvoice(item);
        if (!linkedInvoice && li) linkedInvoice = li;
        mergedLineItems.push(...resolveItemsForTx(item, lr, li));
      });
      const summaryParts = group
        .map((item) => item.itemsSummary || item.notes)
        .filter(Boolean);
      const resolvedSupplierName =
        (first.supplierName && first.supplierName.trim()) ||
        suppliersById.get(first.supplierId)?.name ||
        linkedInvoice?.supplierName ||
        '';
      result.push({
        ...first,
        id: first.id,
        supplierName: resolvedSupplierName,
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
        linkedInvoice,
      });
    }
  }

  // Compute chronological running payable balance per supplier (anchored to supplier.outstandingPayable when available)
  const entriesBySupplier = new Map<string, GroupedLedgerEntry[]>();
  result.forEach((entry) => {
    const arr = entriesBySupplier.get(entry.supplierId) || [];
    arr.push(entry);
    entriesBySupplier.set(entry.supplierId, arr);
  });

  entriesBySupplier.forEach((entries, supId) => {
    const chronological = entries.slice().sort((a, b) => {
      const da = normalizeDateStr(a.date);
      const db = normalizeDateStr(b.date);
      if (da !== db) return da.localeCompare(db);
      return a.id.localeCompare(b.id);
    });
    const allTxNet = chronological.reduce((sum, e) => sum + getTxSignedDelta(e), 0);
    const sup = suppliersById.get(supId);
    const targetCurrent =
      sup && sup.outstandingPayable !== undefined && sup.outstandingPayable !== null
        ? Number(Number(sup.outstandingPayable).toFixed(2))
        : Number(allTxNet.toFixed(2));
    const historicalOffset = Number((targetCurrent - allTxNet).toFixed(2));
    let running = historicalOffset;
    chronological.forEach((entry) => {
      running = Number((running + getTxSignedDelta(entry)).toFixed(2));
      entry.runningBalance = running;
    });
  });

  return result.sort((a, b) => {
    const cmp = (b.date || '').localeCompare(a.date || '');
    if (cmp !== 0) return cmp;
    return (b.id || '').localeCompare(a.id || '');
  });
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

function normalizePhoneCore(phone?: string): string {
  return String(phone || '').replace(/\D/g, '').replace(/^0+/, '');
}

function phonesMatch(a?: string, b?: string): boolean {
  const ca = normalizePhoneCore(a);
  const cb = normalizePhoneCore(b);
  if (ca.length >= 7 && cb.length >= 7) {
    return ca === cb || ca.endsWith(cb) || cb.endsWith(ca);
  }
  const ta = String(a || '').trim().toLowerCase();
  const tb = String(b || '').trim().toLowerCase();
  return Boolean(ta && tb && ta === tb);
}

export interface LinkedCustomerMatch {
  customer?: Customer;
  creditAccount?: CustomerCreditAccount;
  customerId: string;
  customerName: string;
  customerPhone: string;
}

export function findLinkedCustomerForVendor(
  supplier: Supplier,
  customers: Customer[] = [],
  customerCreditAccounts: CustomerCreditAccount[] = []
): LinkedCustomerMatch | null {
  if (!supplier) return null;
  const linkedMatch = supplier.notes?.match(/Linked POS Customer ID:\s*([^\s|]+)/);
  const linkedIdFromNotes = linkedMatch?.[1]?.trim();

  let customer: Customer | undefined;
  let creditAccount: CustomerCreditAccount | undefined;

  if (linkedIdFromNotes) {
    customer = customers.find((c) => c.id === linkedIdFromNotes);
    creditAccount = customerCreditAccounts.find((a) => a.customerId === linkedIdFromNotes);
  }

  if (!customer && supplier.category === 'Customer') {
    if (supplier.phone?.trim()) {
      customer = customers.find((c) => phonesMatch(c.phone, supplier.phone));
    }
    if (!customer && !supplier.phone?.trim() && supplier.name?.trim()) {
      const targetName = supplier.name.trim().toLowerCase();
      customer = customers.find((c) => (c.name || '').trim().toLowerCase() === targetName);
    }
  }

  if (!creditAccount && customer) {
    creditAccount = customerCreditAccounts.find((a) => a.customerId === customer!.id);
  }

  if (!creditAccount && supplier.category === 'Customer' && supplier.phone?.trim()) {
    creditAccount = customerCreditAccounts.find((a) => phonesMatch(a.customerPhone, supplier.phone));
  }

  if (!customer && !creditAccount && !linkedIdFromNotes) return null;

  const customerId = customer?.id || creditAccount?.customerId || linkedIdFromNotes || '';
  if (!customerId) return null;

  return {
    customer,
    creditAccount,
    customerId,
    customerName: customer?.name || creditAccount?.customerName || supplier.name || '',
    customerPhone: customer?.phone || creditAccount?.customerPhone || supplier.phone || '',
  };
}

export function resolveSaleLineItems(sale: SaleTransaction | undefined | null): SupplierTransactionLineItem[] {
  if (!sale) return [];
  const rawItems = safeParseArray<any>(sale.items);
  return rawItems.map((it) => {
    const qty = Number(it?.quantity ?? 0);
    const unitPrice = Number(it?.unitPrice ?? it?.price ?? it?.fabric?.retailPrice ?? 0);
    const lineTotal = Number(it?.customLineTotal ?? it?.total ?? qty * unitPrice);
    const variantSuffix = [it?.selectedVariantColor, it?.selectedVariantSize].filter(Boolean).join(' / ');
    const baseName = it?.fabric?.name || it?.fabricName || it?.name || 'Item';
    return {
      fabricId: it?.fabric?.id || it?.fabricId,
      fabricName: variantSuffix ? `${baseName} (${variantSuffix})` : baseName,
      fabricCode: it?.fabric?.code || it?.fabricCode || '',
      quantity: qty,
      unit: it?.fabric?.unit || it?.unit || '',
      unitCost: unitPrice,
      totalCost: Number(lineTotal.toFixed(2)),
      reason: it?.isReturn ? `Return${it?.returnReason ? `: ${it.returnReason}` : ''}` : undefined,
    };
  });
}

export function resolveReturnLineItems(ret: ReturnExchangeRecord | undefined | null): SupplierTransactionLineItem[] {
  if (!ret) return [];
  const rawItems = safeParseArray<any>(ret.returnedItems);
  return rawItems.map((it) => ({
    fabricId: it?.fabricId,
    fabricName: it?.fabricName || 'Returned Item',
    fabricCode: it?.fabricCode || '',
    quantity: Number(it?.quantity ?? 0),
    unitCost: Number(it?.unitPrice ?? 0),
    totalCost: Number(it?.refundAmount ?? Number(it?.quantity || 0) * Number(it?.unitPrice || 0)),
    reason: ret.type ? `Customer ${ret.type.replace(/_/g, ' ')}` : 'Customer Return',
  }));
}

export interface CustomerVendorUnifiedEntry {
  id: string;
  date: string;
  referenceNumber: string;
  source: 'customer' | 'supplier';
  kind:
    | 'sale_bill'
    | 'sale_credit'
    | 'payment_received'
    | 'customer_return'
    | 'adjustment'
    | 'purchase_bill'
    | 'payment_made'
    | 'debit_note'
    | 'cheque_bounce_reversal';
  label: string;
  paymentMethod?: string;
  description: string;
  amount: number;
  signedDelta: number; // + increases balance owed, - reduces balance owed
  runningBalance: number;
  isVoided?: boolean;
  lineItems: SupplierTransactionLineItem[];
  notes?: string;
  sale?: SaleTransaction;
  customerReturn?: ReturnExchangeRecord;
  supplierEntry?: GroupedLedgerEntry;
}

export interface CustomerVendorResolvedData {
  isCustomerVendor: boolean;
  match: LinkedCustomerMatch | null;
  totalSalesBilled: number;
  totalCollected: number;
  outstandingReceivable: number;
  supplierPurchases: number;
  supplierPaid: number;
  supplierPayable: number;
  linkedSales: SaleTransaction[];
  linkedReturns: ReturnExchangeRecord[];
  linkedCreditTxs: CustomerCreditTransaction[];
  unifiedEntries: CustomerVendorUnifiedEntry[];
}

export function resolveCustomerVendorData(
  supplier: Supplier,
  sources: {
    customers?: Customer[];
    customerCreditAccounts?: CustomerCreditAccount[];
    customerCreditTxs?: CustomerCreditTransaction[];
    sales?: SaleTransaction[];
    returns?: ReturnExchangeRecord[];
    supplierEntries?: GroupedLedgerEntry[];
  }
): CustomerVendorResolvedData {
  const customers = sources.customers || [];
  const customerCreditAccounts = sources.customerCreditAccounts || [];
  const customerCreditTxs = sources.customerCreditTxs || [];
  const sales = sources.sales || [];
  const returns = sources.returns || [];
  const supplierEntries = (sources.supplierEntries || []).filter((e) => e.supplierId === supplier.id);

  const match = findLinkedCustomerForVendor(supplier, customers, customerCreditAccounts);
  const isCustomerVendor = supplier.category === 'Customer' || Boolean(match);

  const supplierPurchases = Number(supplier.totalPurchases || 0);
  const supplierPaid = Number(supplier.paidAmount || 0);
  const supplierPayable = Number(supplier.outstandingPayable || 0);

  if (!isCustomerVendor) {
    return {
      isCustomerVendor: false,
      match: null,
      totalSalesBilled: 0,
      totalCollected: 0,
      outstandingReceivable: 0,
      supplierPurchases,
      supplierPaid,
      supplierPayable,
      linkedSales: [],
      linkedReturns: [],
      linkedCreditTxs: [],
      unifiedEntries: [],
    };
  }

  const custId = match?.customerId || '';
  const custPhone = match?.customerPhone || supplier.phone || '';
  const custNameLower = (match?.customerName || supplier.name || '').trim().toLowerCase();

  const matchesParty = (recCustId?: string, recPhone?: string, recName?: string): boolean => {
    if (custId && recCustId && recCustId === custId) return true;
    if (custPhone && recPhone && phonesMatch(recPhone, custPhone)) return true;
    if (!custPhone && custNameLower && recName && recName.trim().toLowerCase() === custNameLower) return true;
    return false;
  };

  const linkedSales = sales
    .filter((s) => matchesParty(s.customerId, s.customerPhone, s.customerName))
    .slice()
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const linkedReturns = returns
    .filter((r) => matchesParty(r.customerId, r.customerPhone, r.customerName))
    .slice()
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const linkedCreditTxs = customerCreditTxs
    .filter((t) => {
      if (custId && t.customerId === custId) return true;
      return false;
    })
    .slice()
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  const nonVoidedSalesTotal = linkedSales
    .filter((s) => s.status !== 'VOIDED' && s.paymentStatus !== 'VOIDED')
    .reduce((sum, s) => sum + Number(s.grandTotal || 0), 0);

  const rawCustTotalPurchases = Number(match?.customer?.totalPurchases || 0);
  const rawCreditSales = Number(match?.creditAccount?.totalCreditSales || 0);
  const rawCreditPaid = Number(match?.creditAccount?.totalPaymentsReceived || 0);

  const totalSalesBilled = Number(
    Math.max(nonVoidedSalesTotal, rawCustTotalPurchases, rawCreditSales).toFixed(2)
  );
  const outstandingReceivable = Number(
    Math.max(
      0,
      Number(
        match?.customer?.outstandingBalance !== undefined && match.customer.outstandingBalance !== null
          ? match.customer.outstandingBalance
          : match?.creditAccount?.outstandingBalance || 0
      )
    ).toFixed(2)
  );
  const totalCollected = Number(
    Math.max(0, rawCreditPaid, totalSalesBilled - outstandingReceivable).toFixed(2)
  );

  // Build unified entries combining Customer bills/payments/returns (+ any supplier-side bills/payments)
  const rawEntries: CustomerVendorUnifiedEntry[] = [];
  const coveredInvoiceNos = new Set<string>();
  const coveredReturnNos = new Set<string>();

  linkedCreditTxs.forEach((tx) => {
    const amt = Math.max(0, Number(tx.amount || 0));
    const isBounceIncrease =
      tx.type === 'adjustment' &&
      (String(tx.notes || '').toLowerCase().includes('bounc') ||
        String(tx.receiptNumber || '').toUpperCase().startsWith('CHQ-BNC-'));
    const isCreditReduction =
      tx.type === 'payment_received' ||
      tx.type === 'credit_note_return' ||
      (tx.type === 'adjustment' && !isBounceIncrease && amt > 0);
    const isPendingZeroNotice = tx.type === 'adjustment' && !isBounceIncrease && amt === 0;

    const matchedSale = linkedSales.find(
      (s) =>
        (tx.saleId && s.id === tx.saleId) ||
        (tx.invoiceNumber && s.invoiceNumber === tx.invoiceNumber)
    );
    const matchedRet = linkedReturns.find(
      (r) =>
        (tx.returnNumber && r.returnNumber === tx.returnNumber) ||
        (tx.invoiceNumber && r.originalInvoiceNumber === tx.invoiceNumber && tx.type === 'credit_note_return')
    );

    if (matchedSale?.invoiceNumber) coveredInvoiceNos.add(matchedSale.invoiceNumber);
    if (tx.invoiceNumber && tx.type === 'sale_credit') coveredInvoiceNos.add(tx.invoiceNumber);
    if (matchedRet?.returnNumber) coveredReturnNos.add(matchedRet.returnNumber);
    if (tx.returnNumber) coveredReturnNos.add(tx.returnNumber);

    const lineItems =
      tx.type === 'credit_note_return'
        ? resolveReturnLineItems(matchedRet)
        : matchedSale
        ? resolveSaleLineItems(matchedSale)
        : [];

    const summary =
      lineItems.length > 0
        ? `${lineItems.length} item${lineItems.length === 1 ? '' : 's'} (${lineItems
            .slice(0, 3)
            .map((i) => i.fabricName)
            .join(', ')}${lineItems.length > 3 ? '...' : ''})`
        : tx.notes || (tx.type === 'payment_received' ? 'Customer payment received' : tx.invoiceNumber || '');

    rawEntries.push({
      id: `cctx_${tx.id}`,
      date: tx.date,
      referenceNumber: tx.receiptNumber || tx.returnNumber || tx.invoiceNumber || tx.id,
      source: 'customer',
      kind:
        tx.type === 'payment_received'
          ? 'payment_received'
          : tx.type === 'credit_note_return'
          ? 'customer_return'
          : tx.type === 'adjustment'
          ? 'adjustment'
          : 'sale_credit',
      label:
        tx.type === 'payment_received'
          ? 'Payment Received'
          : tx.type === 'credit_note_return'
          ? 'Customer Return (CN)'
          : isBounceIncrease
          ? 'Cheque Bounced (+Due)'
          : isPendingZeroNotice
          ? 'Cheque Pending'
          : tx.type === 'adjustment'
          ? 'Adjustment'
          : 'Credit Sale Bill',
      paymentMethod: tx.paymentMode,
      description: summary,
      amount: amt,
      signedDelta: isPendingZeroNotice ? 0 : isCreditReduction ? -amt : amt,
      runningBalance: 0,
      lineItems,
      notes: tx.notes,
      sale: matchedSale,
      customerReturn: matchedRet,
    });
  });

  // Include non-credit / cash / card / wholesale POS sales bills not already in creditTxs
  linkedSales.forEach((sale) => {
    if (coveredInvoiceNos.has(sale.invoiceNumber)) return;
    const isVoided = sale.status === 'VOIDED' || sale.paymentStatus === 'VOIDED';
    const items = resolveSaleLineItems(sale);
    const payments = safeParseObject<any>(sale.payments, {});
    let pm = 'cash';
    if (Number(payments.card || 0) > 0) pm = 'card';
    else if (Number(payments.upiOnline || 0) > 0) pm = 'upi';
    else if (Number(payments.cheque || 0) > 0) pm = 'cheque';
    else if (Number(payments.creditHandExchange || 0) > 0) pm = 'credit';

    rawEntries.push({
      id: `sale_${sale.id}`,
      date: sale.date,
      referenceNumber: sale.invoiceNumber || sale.id,
      source: 'customer',
      kind: 'sale_bill',
      label: isVoided ? 'Sales Bill (Voided)' : `Sales Bill (${sale.paymentStatus || pm})`,
      paymentMethod: pm,
      description:
        items.length > 0
          ? `${items.length} item${items.length === 1 ? '' : 's'} (${items
              .slice(0, 3)
              .map((i) => i.fabricName)
              .join(', ')}${items.length > 3 ? '...' : ''})`
          : sale.customNotes || sale.notes || 'POS Sales Bill',
      amount: Number(sale.grandTotal || 0),
      signedDelta: 0, // Settled cash/card sale (unless credit already tracked in customerCreditTxs)
      runningBalance: 0,
      isVoided,
      lineItems: items,
      notes: sale.customNotes || sale.notes,
      sale,
    });
  });

  // Include customer returns not already in creditTxs
  linkedReturns.forEach((ret) => {
    if (coveredReturnNos.has(ret.returnNumber)) return;
    const items = resolveReturnLineItems(ret);
    rawEntries.push({
      id: `ret_${ret.id}`,
      date: ret.date,
      referenceNumber: ret.returnNumber || ret.originalInvoiceNumber || ret.id,
      source: 'customer',
      kind: 'customer_return',
      label: `Return (${String(ret.type || 'refund').replace(/_/g, ' ')})`,
      paymentMethod: ret.type,
      description:
        items.length > 0
          ? `${items.length} item${items.length === 1 ? '' : 's'} returned (${items
              .slice(0, 3)
              .map((i) => i.fabricName)
              .join(', ')}${items.length > 3 ? '...' : ''})`
          : `Return for #${ret.originalInvoiceNumber}`,
      amount: Number(ret.totalRefundValue || 0),
      signedDelta: 0,
      runningBalance: 0,
      lineItems: items,
      notes: ret.notes,
      customerReturn: ret,
    });
  });

  // Compute running balance for customer-side entries anchored to outstandingReceivable
  const custChrono = rawEntries.slice().sort((a, b) => {
    const da = normalizeDateStr(a.date);
    const db = normalizeDateStr(b.date);
    if (da !== db) return da.localeCompare(db);
    return a.id.localeCompare(b.id);
  });
  const custSignedNet = custChrono.reduce((s, e) => s + e.signedDelta, 0);
  let custRunning = Number((outstandingReceivable - custSignedNet).toFixed(2));
  custChrono.forEach((e) => {
    custRunning = Number((custRunning + e.signedDelta).toFixed(2));
    e.runningBalance = custRunning;
  });

  // Append any supplier-side transactions if this customer-vendor ALSO supplies goods
  supplierEntries.forEach((se) => {
    const isBill = se.type === 'purchase_bill';
    const isReturn = se.type === 'debit_note';
    const isBounce = se.type === 'cheque_bounce_reversal';
    rawEntries.push({
      id: `sup_${se.id}`,
      date: se.date,
      referenceNumber: se.referenceNumber || se.id,
      source: 'supplier',
      kind: se.type,
      label: isBill
        ? 'Purchase Bill'
        : isReturn
        ? 'Debit Note / RTV'
        : isBounce
        ? 'Cheque Bounced (+Payable)'
        : 'Payment Disbursed',
      paymentMethod: se.paymentMethod,
      description: se.itemsSummary || se.notes || '',
      amount: Number(se.amount || 0),
      signedDelta: isBill || isBounce ? Number(se.amount || 0) : -Number(se.amount || 0),
      runningBalance: Number(se.runningBalance ?? 0),
      lineItems: se.resolvedLineItems,
      notes: se.notes,
      supplierEntry: se,
    });
  });

  const sortedNewest = rawEntries.sort((a, b) => {
    const cmp = (b.date || '').localeCompare(a.date || '');
    if (cmp !== 0) return cmp;
    return (b.id || '').localeCompare(a.id || '');
  });

  return {
    isCustomerVendor: true,
    match,
    totalSalesBilled,
    totalCollected,
    outstandingReceivable,
    supplierPurchases,
    supplierPaid,
    supplierPayable,
    linkedSales,
    linkedReturns,
    linkedCreditTxs,
    unifiedEntries: sortedNewest,
  };
}

export function computeCustomerVendorLedgerStatement(
  supplier: Supplier,
  resolved: CustomerVendorResolvedData,
  fromDate: string,
  toDate: string
): VendorLedgerStatement {
  const safeFrom = normalizeDateStr(fromDate) || '1970-01-01';
  const safeTo = normalizeDateStr(toDate) || new Date().toISOString().slice(0, 10);

  const custEntries = resolved.unifiedEntries
    .filter((e) => e.source === 'customer')
    .slice()
    .sort((a, b) => {
      const da = normalizeDateStr(a.date);
      const db = normalizeDateStr(b.date);
      if (da !== db) return da.localeCompare(db);
      return a.id.localeCompare(b.id);
    });

  const allNet = custEntries.reduce((s, e) => s + e.signedDelta, 0);
  const currentBalance = resolved.outstandingReceivable;
  const historicalOffset = Number((currentBalance - allNet).toFixed(2));
  const priorNet = custEntries
    .filter((e) => normalizeDateStr(e.date) < safeFrom)
    .reduce((s, e) => s + e.signedDelta, 0);
  const openingBalance = Number((historicalOffset + priorNet).toFixed(2));

  let running = openingBalance;
  let periodPurchases = 0;
  let periodPayments = 0;
  let periodReturns = 0;

  const rows: VendorLedgerSummaryRow[] = custEntries
    .filter((e) => {
      const d = normalizeDateStr(e.date);
      return d >= safeFrom && d <= safeTo;
    })
    .map((e) => {
      running = Number((running + e.signedDelta).toFixed(2));
      const isSale = e.kind === 'sale_bill' || e.kind === 'sale_credit';
      const isPay = e.kind === 'payment_received';
      const isRet = e.kind === 'customer_return';
      if (isSale && !e.isVoided) periodPurchases = Number((periodPurchases + e.amount).toFixed(2));
      else if (isPay) periodPayments = Number((periodPayments + e.amount).toFixed(2));
      else if (isRet) periodReturns = Number((periodReturns + e.amount).toFixed(2));

      return {
        id: e.id,
        date: normalizeDateStr(e.date),
        referenceNumber: e.referenceNumber,
        type: isRet ? 'debit_note' : isPay ? 'payment_made' : 'purchase_bill',
        typeLabel: e.label,
        paymentMethodLabel: (e.paymentMethod || 'CASH').replace(/_/g, ' ').toUpperCase(),
        particulars: e.notes || e.description || e.referenceNumber,
        purchaseAmount: isSale ? e.amount : 0,
        creditOrPaidAmount: isPay || isRet ? e.amount : 0,
        runningBalance: running,
      };
    });

  return {
    supplier: {
      ...supplier,
      totalPurchases: resolved.totalSalesBilled,
      paidAmount: resolved.totalCollected,
      outstandingPayable: resolved.outstandingReceivable,
    },
    fromDate: safeFrom,
    toDate: safeTo,
    openingBalance,
    closingBalance: running,
    currentBalance,
    periodPurchases,
    periodPayments,
    periodReturns,
    rows,
  };
}
