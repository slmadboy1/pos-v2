import { describe, it, expect } from 'vitest';
import { resolvePurchaseDocumentDestination } from '../utils/productInventoryUtils';
import type {
  GoodsReceivedNote,
  InwardPurchaseOrder,
  PurchaseOrder,
  SupplierTransaction,
} from '../types';

describe('resolvePurchaseDocumentDestination', () => {
  const sampleGrn = {
    id: 'grn-1',
    grnNumber: 'GRN-2026-0042',
    vendorInvoiceNumber: 'VINV-881',
  } as unknown as GoodsReceivedNote;

  const sampleInwardPo = {
    id: 'ipo-1',
    poNumber: 'IPO-2026-019',
  } as unknown as InwardPurchaseOrder;

  const sampleWholesalePo = {
    id: 'po-w-1',
    poNumber: 'PO-MILL-501',
  } as unknown as PurchaseOrder;

  const sampleSupplierBill = {
    id: 'st-1',
    type: 'purchase_bill',
    referenceNumber: 'PB-MAN-9941',
  } as unknown as SupplierTransaction;

  it('routes GRN references to purchase_orders with grn subTab', () => {
    const dest = resolvePurchaseDocumentDestination({
      docNumber: 'GRN-2026-0042',
      goodsReceivedNotes: [sampleGrn],
    });
    expect(dest).toEqual({
      tab: 'purchase_orders',
      subTab: 'grn',
      filter: 'GRN-2026-0042',
      billNumber: 'GRN-2026-0042',
    });
  });

  it('routes Inward PO references to purchase_orders with po subTab', () => {
    const dest = resolvePurchaseDocumentDestination({
      docNumber: 'IPO-2026-019',
      inwardPurchaseOrders: [sampleInwardPo],
    });
    expect(dest).toEqual({
      tab: 'purchase_orders',
      subTab: 'po',
      filter: 'IPO-2026-019',
      billNumber: 'IPO-2026-019',
    });
  });

  it('routes Wholesale Mill PO references to wholesale supply_chain subTab', () => {
    const dest = resolvePurchaseDocumentDestination({
      docNumber: 'PO-MILL-501',
      purchaseOrders: [sampleWholesalePo],
    });
    expect(dest).toEqual({
      tab: 'wholesale',
      subTab: 'supply_chain',
      filter: 'PO-MILL-501',
      billNumber: 'PO-MILL-501',
    });
  });

  it('routes supplier purchase bills (PB-MAN-...) to accounting purchases by default', () => {
    const dest = resolvePurchaseDocumentDestination({
      docNumber: 'PB-MAN-9941',
      supplierName: 'Vastra Silk Mills',
      supplierTransactions: [sampleSupplierBill],
    });
    expect(dest).toEqual({
      tab: 'accounting',
      subTab: 'purchases',
      filter: 'PB-MAN-9941',
      billNumber: 'PB-MAN-9941',
    });
  });

  it('routes PB-DIRECT with supplierName to accounting purchases filtered by supplier name', () => {
    const dest = resolvePurchaseDocumentDestination({
      docNumber: 'PB-DIRECT',
      supplierName: 'Loomcraft House',
    });
    expect(dest).toEqual({
      tab: 'accounting',
      subTab: 'purchases',
      filter: 'Loomcraft House',
      billNumber: 'PB-DIRECT',
    });
  });

  it('falls back to vendor ledger when accounting is disabled for the user role', () => {
    const dest = resolvePurchaseDocumentDestination({
      docNumber: 'PB-MAN-9941',
      supplierName: 'Vastra Silk Mills',
      supplierTransactions: [sampleSupplierBill],
      canAccess: {
        accounting: false,
        vendors: true,
        purchaseOrders: true,
        wholesale: true,
      },
    });
    expect(dest).toEqual({
      tab: 'vendors',
      subTab: 'ledger',
      filter: 'PB-MAN-9941',
      billNumber: 'PB-MAN-9941',
    });
  });

  it('falls back from GRN/Inward PO to accounting/vendors when purchaseOrders module is disabled', () => {
    const dest = resolvePurchaseDocumentDestination({
      docNumber: 'GRN-2026-0042',
      goodsReceivedNotes: [sampleGrn],
      canAccess: {
        purchaseOrders: false,
        accounting: true,
        vendors: true,
        wholesale: true,
      },
    });
    expect(dest).toEqual({
      tab: 'accounting',
      subTab: 'purchases',
      filter: 'GRN-2026-0042',
      billNumber: 'GRN-2026-0042',
    });
  });

  it('returns null when every candidate destination module is restricted', () => {
    const dest = resolvePurchaseDocumentDestination({
      docNumber: 'PB-MAN-9941',
      canAccess: {
        accounting: false,
        vendors: false,
        purchaseOrders: false,
        wholesale: false,
      },
    });
    expect(dest).toBeNull();
  });
});
