import { describe, it, expect } from 'vitest';
import {
  parseCsvNumber,
  getFabricBranchStock,
  getFabricTotalStock,
  matchesProductIdentity,
  matchesPurchaseOrderItem,
  computeProductAuditMetrics,
  mergeAndDedupeFabrics,
} from '../utils/productInventoryUtils';
import {
  FabricItem,
  InwardPurchaseOrder,
  Location,
  ReturnExchangeRecord,
  SaleTransaction,
  VendorReturn,
} from '../types';

const makeLocations = (): Location[] => [
  { id: 'loc_main', name: 'Main Showroom', code: 'MAIN', type: 'showroom', address: '', phone: '', taxNumber: '' },
  { id: 'loc_kky', name: 'Kattankudy Branch', code: 'KKY', type: 'showroom', address: '', phone: '', taxNumber: '' },
  { id: 'loc_wh', name: 'Central Warehouse', code: 'WH1', type: 'warehouse', address: '', phone: '', taxNumber: '' },
];

const makeFabric = (overrides: Partial<FabricItem> = {}): FabricItem => ({
  id: 'fab_1',
  code: 'SKU-101',
  barcode: 'BAR-101',
  name: 'Banarasi Silk Red',
  category: 'Silk',
  weave: 'Brocade',
  color: 'Red',
  colorHex: '#cc0000',
  widthInches: 44,
  gsm: 120,
  rollId: 'R-101',
  batchNumber: 'B-101',
  unit: 'meters',
  costPrice: 500,
  retailPrice: 950,
  wholesalePrice: 780,
  minWholesaleQty: 5,
  taxRatePercent: 5,
  hsnCode: '5007',
  featuredImage: '',
  description: '',
  stockByLocation: { loc_main: 20, loc_kky: 10 },
  ...overrides,
});

describe('parseCsvNumber', () => {
  it('parses thousands commas and currency symbols cleanly', () => {
    expect(parseCsvNumber('1,250.75')).toBe(1250.75);
    expect(parseCsvNumber('Rs 1,200')).toBe(1200);
    expect(parseCsvNumber('  LKR 45,678.90  ')).toBe(45678.9);
    expect(parseCsvNumber(350)).toBe(350);
  });

  it('returns NaN for blank or non-numeric strings', () => {
    expect(Number.isNaN(parseCsvNumber(''))).toBe(true);
    expect(Number.isNaN(parseCsvNumber('   '))).toBe(true);
    expect(Number.isNaN(parseCsvNumber(null))).toBe(true);
    expect(Number.isNaN(parseCsvNumber(undefined))).toBe(true);
    expect(Number.isNaN(parseCsvNumber('N/A'))).toBe(true);
  });
});

describe('getFabricBranchStock & getFabricTotalStock', () => {
  it('safely sums stringified numbers, ignores NaN/negatives, and preserves active-branch parity', () => {
    const locations = makeLocations();
    const fab = makeFabric({
      stockByLocation: {
        loc_main: '12.5' as unknown as number,
        loc_kky: 7.5,
        loc_wh: -4,
        loc_legacy: 'bad' as unknown as number,
      },
    });

    expect(getFabricBranchStock(fab, 'loc_main')).toBe(12.5);
    expect(getFabricBranchStock(fab, 'loc_kky')).toBe(7.5);
    expect(getFabricBranchStock(fab, 'loc_wh')).toBe(0);
    expect(getFabricTotalStock(fab, locations)).toBe(20);
  });
});

describe('Strict Product Identity Isolation & Audit Math', () => {
  it('never bleeds sales, returns, or purchase orders between two products sharing a color or placeholder SKU', () => {
    const locations = makeLocations();
    const productA = makeFabric({
      id: 'fab_a',
      code: 'SKU-000',
      barcode: '0000000000',
      name: 'Cotton Poplin Crimson',
      color: 'Red',
      stockByLocation: { loc_main: 50 },
    });
    const productB = makeFabric({
      id: 'fab_b',
      code: 'SKU-000',
      barcode: '0000000000',
      name: 'Raw Silk Ruby',
      color: 'Red',
      stockByLocation: { loc_main: 30 },
    });

    expect(
      matchesProductIdentity(productA, {
        fabricId: 'fab_b',
        fabricCode: 'SKU-000',
        barcode: '0000000000',
      })
    ).toBe(false);

    expect(
      matchesProductIdentity(productA, {
        fabricCode: 'SKU-000',
        barcode: '0000000000',
      })
    ).toBe(false);

    expect(
      matchesPurchaseOrderItem(productA, {
        fabricId: 'fab_b',
        fabricCode: 'SKU-000',
        fabricName: 'Raw Silk Ruby',
      })
    ).toBe(false);

    const sales: SaleTransaction[] = [
      {
        id: 'sale_1',
        invoiceNumber: 'INV-1001',
        date: '2026-11-15T10:00:00Z',
        locationId: 'loc_main',
        customerName: 'Amina',
        customerPhone: '0770000000',
        cashierId: 'u1',
        cashierName: 'Staff',
        subtotal: 4750,
        discountTotal: 0,
        taxTotal: 0,
        taxBreakdown: [],
        loyaltyPointsUsed: 0,
        loyaltyDiscount: 0,
        loyaltyPointsEarned: 0,
        grandTotal: 4750,
        payments: {
          cash: 4750,
          card: 0,
          cheque: 0,
          creditHandExchange: 0,
          upiOnline: 0,
        },
        paymentStatus: 'paid',
        items: [
          {
            fabric: productB,
            quantity: 5,
            unitPrice: 950,
            discountPercent: 0,
            discountType: 'fixed',
            discountAmount: 0,
            taxRatePercent: 5,
          },
          {
            fabric: productA,
            quantity: 2,
            unitPrice: 950,
            discountPercent: 0,
            discountType: 'fixed',
            discountAmount: 0,
            taxRatePercent: 5,
          },
          {
            // POS Exchange Return line for productA — must count in returns, NOT sales!
            fabric: productA,
            quantity: 1,
            unitPrice: 950,
            discountPercent: 0,
            discountType: 'fixed',
            discountAmount: 0,
            taxRatePercent: 5,
            isReturn: true,
            returnSourceInvoice: 'INV-0999',
          },
        ],
      },
    ];

    const returns: ReturnExchangeRecord[] = [
      {
        id: 'ret_1',
        returnNumber: 'RET-1',
        originalSaleId: 'sale_1',
        originalInvoiceNumber: 'INV-1001',
        date: '2026-11-15T11:00:00Z',
        locationId: 'loc_main',
        customerName: 'Amina',
        type: 'cash_refund',
        returnedItems: [
          {
            fabricId: 'fab_b',
            fabricName: 'Raw Silk Ruby',
            fabricCode: 'SKU-000',
            quantity: 3,
            unitPrice: 950,
            refundAmount: 2850,
          },
        ],
        totalRefundValue: 2850,
        differenceAmount: -2850,
        settlementMethod: 'cash',
        processedBy: 'Staff',
      },
    ];

    const vendorReturns: VendorReturn[] = [
      {
        id: 'rtv_1',
        returnNumber: 'RTV-1',
        debitNoteNumber: 'DN-1',
        date: '2026-11-15',
        supplierId: 'sup_1',
        supplierName: 'Mill 1',
        locationId: 'loc_main',
        locationName: 'Main Showroom',
        subtotal: 2000,
        taxAdjustment: 0,
        settlementType: 'debit_note_payable_deduction',
        items: [
          {
            fabricId: 'fab_b',
            fabricName: 'Raw Silk Ruby',
            fabricCode: 'SKU-000',
            metersOrUnits: 4,
            unit: 'meters',
            unitCostPrice: 500,
            totalDebitAmount: 2000,
            returnReason: 'damaged_in_transit',
          },
        ],
        totalDebitAmount: 2000,
        status: 'dispatched',
        createdBy: 'Admin',
      },
    ];

    const pos: InwardPurchaseOrder[] = [
      {
        id: 'po_1',
        poNumber: 'PO-1',
        date: '2026-11-10',
        supplierId: 'sup_1',
        supplierName: 'Mill 1',
        locationId: 'loc_main',
        status: 'fully_received',
        subtotal: 20000,
        taxTotal: 0,
        grandTotal: 20000,
        items: [
          {
            id: 'poi_1',
            fabricName: 'Raw Silk Ruby',
            category: 'Silk',
            color: 'Red',
            orderedMeters: 40,
            receivedMeters: 40,
            unitCostRate: 500,
            taxPercent: 0,
            lineTotal: 20000,
          },
        ],
        createdBy: 'Admin',
      },
    ];

    const auditA = computeProductAuditMetrics({
      fabric: productA,
      sales,
      returns,
      vendorReturns,
      inwardPurchaseOrders: pos,
      locations,
    });

    // Product A must ONLY see its 2 sold and 1 POS exchange return, zero bleed from Product B!
    expect(auditA.fabricSales).toHaveLength(1);
    expect(auditA.totalSoldQty).toBe(2);
    expect(auditA.totalSalesRevenue).toBe(1900);
    expect(auditA.fabricCustomerReturns).toHaveLength(1);
    expect(auditA.totalCustomerReturnedQty).toBe(1);
    expect(auditA.totalVendorReturnedQty).toBe(0);
    expect(auditA.fabricInwardPOs).toHaveLength(0);
    expect(auditA.currentTotalStock).toBe(50);
  });
});

describe('mergeAndDedupeFabrics (1000 products + 4 sold cloud recovery)', () => {
  it('preserves all 1000 local products when Firestore only has 4 sold items and marks 996 missingInRemote', () => {
    const local1000: FabricItem[] = Array.from({ length: 1000 }, (_, i) =>
      makeFabric({
        id: `fab_csv_${i + 1}`,
        code: `SKU-${i + 1}`,
        barcode: `BAR-${String(i + 1).padStart(5, '0')}`,
        name: `Product ${i + 1}`,
        stockByLocation: { loc_main: 25 },
      })
    );

    // Simulate Firestore only containing 4 sold items whose batch write succeeded during sale
    const remote4: FabricItem[] = [0, 1, 2, 3].map((idx) => ({
      ...local1000[idx],
      stockByLocation: { loc_main: 20 },
    }));

    const { merged, missingInRemote } = mergeAndDedupeFabrics(remote4, local1000);

    expect(merged).toHaveLength(1000);
    expect(missingInRemote).toHaveLength(996);
    // Remote stock (20) wins for the 4 sold items, while remaining 996 local items keep their stock (25)
    expect(merged.find((f) => f.id === 'fab_csv_1')?.stockByLocation.loc_main).toBe(20);
    expect(merged.find((f) => f.id === 'fab_csv_500')?.stockByLocation.loc_main).toBe(25);
  });
});
