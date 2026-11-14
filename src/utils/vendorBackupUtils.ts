import {
  Supplier,
  SupplierTransaction,
  InwardPurchaseOrder,
  PurchaseOrder,
  GoodsReceivedNote,
  VendorReturn,
  SupplierPaymentReminder,
  FabricItem,
} from '../types';

export interface VendorDeletionDatasets {
  supplierTransactions: SupplierTransaction[];
  inwardPurchaseOrders: InwardPurchaseOrder[];
  purchaseOrders: PurchaseOrder[];
  goodsReceivedNotes: GoodsReceivedNote[];
  vendorReturns: VendorReturn[];
  supplierPaymentReminders: SupplierPaymentReminder[];
  fabrics: FabricItem[];
}

export interface VendorDeletionImpact {
  supplierId: string;
  supplierName: string;
  outstandingPayable: number;
  transactions: SupplierTransaction[];
  inwardPOs: InwardPurchaseOrder[];
  purchaseOrders: PurchaseOrder[];
  grns: GoodsReceivedNote[];
  vendorReturns: VendorReturn[];
  reminders: SupplierPaymentReminder[];
  linkedFabrics: FabricItem[];
  totalLinkedRecords: number;
}

export interface VendorBackupReceipt {
  jsonFilename: string;
  csvFilename: string;
  exportedAt: string;
  totalRecordsArchived: number;
}

export function buildVendorDeletionImpact(
  supplier: Supplier,
  datasets: VendorDeletionDatasets
): VendorDeletionImpact {
  const sid = supplier.id;
  const supNameLower = (supplier.name || '').trim().toLowerCase();
  const transactions = (datasets.supplierTransactions || []).filter((t) => t.supplierId === sid);
  const inwardPOs = (datasets.inwardPurchaseOrders || []).filter((p) => p.supplierId === sid);
  const purchaseOrders = (datasets.purchaseOrders || []).filter(
    (p) => supNameLower && (p.supplierName || '').trim().toLowerCase() === supNameLower
  );
  const grns = (datasets.goodsReceivedNotes || []).filter((g) => g.supplierId === sid);
  const vendorReturns = (datasets.vendorReturns || []).filter((r) => r.supplierId === sid);
  const reminders = (datasets.supplierPaymentReminders || []).filter((r) => r.supplierId === sid);
  const linkedFabrics = (datasets.fabrics || []).filter((f) => f.supplierId === sid);

  const totalLinkedRecords =
    transactions.length +
    inwardPOs.length +
    purchaseOrders.length +
    grns.length +
    vendorReturns.length +
    reminders.length;

  return {
    supplierId: sid,
    supplierName: supplier.name,
    outstandingPayable: Number(supplier.outstandingPayable || 0),
    transactions,
    inwardPOs,
    purchaseOrders,
    grns,
    vendorReturns,
    reminders,
    linkedFabrics,
    totalLinkedRecords,
  };
}

function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (str.includes('"') || str.includes(',') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports a complete pre-deletion backup of all vendor profile, ledger transactions,
 * POs, GRNs, vendor returns, reminders, and linked catalog references.
 */
export function exportVendorFullArchive(
  supplier: Supplier,
  datasets: VendorDeletionDatasets,
  exportedBy: string
): VendorBackupReceipt {
  const impact = buildVendorDeletionImpact(supplier, datasets);
  const exportedAt = new Date().toISOString();
  const dateTag = exportedAt.slice(0, 10);
  const safeName = (supplier.name || supplier.id)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'vendor';

  const jsonFilename = `vendor_backup_${safeName}_${dateTag}.json`;
  const csvFilename = `vendor_statement_${safeName}_${dateTag}.csv`;

  const archivePayload = {
    schemaVersion: '1.0',
    archiveType: 'PRE_DELETION_VENDOR_BACKUP',
    exportedAt,
    exportedBy,
    summary: {
      supplierId: supplier.id,
      supplierName: supplier.name,
      category: supplier.category,
      phone: supplier.phone,
      email: supplier.email || '',
      totalPurchases: Number(supplier.totalPurchases || 0),
      paidAmount: Number(supplier.paidAmount || 0),
      outstandingPayable: Number(supplier.outstandingPayable || 0),
      counts: {
        supplierTransactions: impact.transactions.length,
        inwardPurchaseOrders: impact.inwardPOs.length,
        purchaseOrders: impact.purchaseOrders.length,
        goodsReceivedNotes: impact.grns.length,
        vendorReturns: impact.vendorReturns.length,
        paymentReminders: impact.reminders.length,
        linkedCatalogFabrics: impact.linkedFabrics.length,
      },
    },
    supplierProfile: supplier,
    supplierTransactions: impact.transactions,
    inwardPurchaseOrders: impact.inwardPOs,
    purchaseOrders: impact.purchaseOrders,
    goodsReceivedNotes: impact.grns,
    vendorReturns: impact.vendorReturns,
    supplierPaymentReminders: impact.reminders,
    linkedFabricsSnapshot: impact.linkedFabrics.map((f) => ({
      id: f.id,
      code: f.code,
      name: f.name,
      category: f.category,
      costPrice: f.costPrice,
      retailPrice: f.retailPrice,
      stockByLocation: f.stockByLocation,
    })),
  };

  triggerFileDownload(
    JSON.stringify(archivePayload, null, 2),
    jsonFilename,
    'application/json;charset=utf-8'
  );

  // Also generate an easy-to-open Excel/CSV statement of all account activity
  const csvRows: string[] = [
    ['Section', 'Date', 'Reference', 'Type / Status', 'Method', 'Amount', 'Details'].join(','),
    [
      'VENDOR_PROFILE',
      dateTag,
      supplier.id,
      supplier.category,
      'SUMMARY',
      Number(supplier.outstandingPayable || 0).toFixed(2),
      `${supplier.name} | Total Purchases: ${Number(supplier.totalPurchases || 0).toFixed(2)} | Paid: ${Number(supplier.paidAmount || 0).toFixed(2)} | Outstanding: ${Number(supplier.outstandingPayable || 0).toFixed(2)}`,
    ]
      .map(escapeCsvCell)
      .join(','),
  ];

  impact.transactions.forEach((tx) => {
    csvRows.push(
      [
        'LEDGER_TX',
        tx.date,
        tx.referenceNumber || tx.id,
        tx.type,
        tx.paymentMethod || '',
        Number(tx.amount || 0).toFixed(2),
        `${tx.itemsSummary || ''} ${tx.notes || ''}`.trim(),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  impact.inwardPOs.forEach((po) => {
    csvRows.push(
      [
        'INWARD_PO',
        po.date,
        po.poNumber,
        po.status,
        '',
        Number(po.grandTotal || 0).toFixed(2),
        `${po.items?.length || 0} items | ${po.notes || ''}`.trim(),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  impact.purchaseOrders.forEach((po) => {
    csvRows.push(
      [
        'PURCHASE_ORDER',
        po.orderDate,
        po.poNumber,
        po.status,
        '',
        Number(po.totalAmount || 0).toFixed(2),
        po.millLocation || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  impact.grns.forEach((grn) => {
    csvRows.push(
      [
        'GRN_RECEIPT',
        grn.date,
        grn.grnNumber,
        grn.poNumber || 'DIRECT',
        '',
        Number(grn.totalAcceptedAmount || 0).toFixed(2),
        `Vendor Inv: ${grn.vendorInvoiceNumber || 'N/A'} | Shortage: ${grn.totalShortageMeters || 0}m`,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  impact.vendorReturns.forEach((rtv) => {
    csvRows.push(
      [
        'VENDOR_RETURN_RTV',
        rtv.date,
        rtv.debitNoteNumber || rtv.returnNumber,
        rtv.status,
        rtv.settlementType,
        Number(rtv.totalDebitAmount || 0).toFixed(2),
        rtv.notes || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  impact.reminders.forEach((rem) => {
    csvRows.push(
      [
        'PAYMENT_REMINDER',
        rem.dueDate,
        rem.id,
        rem.status,
        '',
        Number(rem.amount || 0).toFixed(2),
        rem.notes || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  triggerFileDownload(
    csvRows.join('\n'),
    csvFilename,
    'text/csv;charset=utf-8'
  );

  return {
    jsonFilename,
    csvFilename,
    exportedAt,
    totalRecordsArchived: impact.totalLinkedRecords + 1,
  };
}
