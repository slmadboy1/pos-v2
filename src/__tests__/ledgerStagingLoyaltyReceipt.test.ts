import { describe, it, expect } from 'vitest';
import { safeImageSrc } from '../utils/imageUtils';
import { formatLiveReceiptDateTime, resolveReceiptFontSizes } from '../utils/liveDateTime';
import { groupSupplierLedgerTransactions, stripUndefinedFields } from '../utils/vendorLedgerUtils';
import { sanitizeFabricItem } from '../utils/dbSchemaMigrator';
import { generateReceiptHtml } from '../utils/printReceipt';
import { INITIAL_STORE_SETTINGS, INITIAL_LOCATIONS } from '../data/initialData';
import { Location, StoreSettings, SupplierTransaction, VendorReturn } from '../types';

describe('Image Source Guard (safeImageSrc)', () => {
  it('returns undefined for empty, whitespace, null, and stringified null/undefined values', () => {
    expect(safeImageSrc('')).toBeUndefined();
    expect(safeImageSrc('   ')).toBeUndefined();
    expect(safeImageSrc(null)).toBeUndefined();
    expect(safeImageSrc(undefined)).toBeUndefined();
    expect(safeImageSrc('null')).toBeUndefined();
    expect(safeImageSrc('undefined')).toBeUndefined();
  });

  it('preserves trimmed valid URLs and base64 data URIs', () => {
    expect(safeImageSrc('  https://example.com/logo.png  ')).toBe('https://example.com/logo.png');
    expect(safeImageSrc('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=');
  });
});

describe('Vendor Ledger Bill-Wise Grouping & Firestore Sanitization', () => {
  it('consolidates split legacy CSV voucher rows sharing a batch prefix into one bill-wise entry with line items', () => {
    const txs: SupplierTransaction[] = [
      {
        id: 'stx_1',
        supplierId: 'sup_1',
        supplierName: 'Varanasi Looms',
        type: 'purchase_bill',
        date: '2026-11-15',
        referenceNumber: 'PB-4821-1',
        amount: 2500,
        notes: 'CSV Batch Inward',
        itemsSummary: '10m Banarasi Silk (BS-01) @ Rs250/m',
        locationId: 'loc_main',
      },
      {
        id: 'stx_2',
        supplierId: 'sup_1',
        supplierName: 'Varanasi Looms',
        type: 'purchase_bill',
        date: '2026-11-15',
        referenceNumber: 'PB-4821-2',
        amount: 1500,
        notes: 'CSV Batch Inward',
        itemsSummary: '15m Linen Weave (LW-02) @ Rs100/m',
        locationId: 'loc_main',
      },
      {
        id: 'stx_3',
        supplierId: 'sup_1',
        supplierName: 'Varanasi Looms',
        type: 'payment_made',
        date: '2026-11-15',
        referenceNumber: 'PAY-PB-4821',
        amount: 2000,
        paymentMethod: 'cash',
        notes: 'Advance payment',
        locationId: 'loc_main',
      },
    ];

    const grouped = groupSupplierLedgerTransactions(txs, [], 'Rs');
    expect(grouped).toHaveLength(2);

    const purchaseBill = grouped.find((g) => g.type === 'purchase_bill');
    expect(purchaseBill).toBeDefined();
    expect(purchaseBill!.referenceNumber).toBe('PB-4821');
    expect(purchaseBill!.amount).toBe(4000);
    expect(purchaseBill!.sourceTransactionIds).toEqual(['stx_1', 'stx_2']);
    expect(purchaseBill!.resolvedLineItems).toHaveLength(2);
    expect(purchaseBill!.resolvedLineItems[0].fabricCode).toBe('BS-01');
    expect(purchaseBill!.resolvedLineItems[1].fabricCode).toBe('LW-02');
  });

  it('attaches linked VendorReturn details onto debit_note entries for inline product breakdown', () => {
    const returns: VendorReturn[] = [
      {
        id: 'vr_10',
        returnNumber: 'RTV-2026-010',
        debitNoteNumber: 'DN-9001',
        supplierId: 'sup_1',
        supplierName: 'Varanasi Looms',
        locationId: 'loc_main',
        locationName: 'Main Flagship Showroom',
        date: '2026-11-15',
        items: [
          {
            fabricId: 'fab_1',
            fabricName: 'Banarasi Silk',
            fabricCode: 'BS-01',
            metersOrUnits: 4,
            unit: 'meters',
            unitCostPrice: 250,
            totalDebitAmount: 1000,
            returnReason: 'manufacturing_defect',
          },
        ],
        subtotal: 1000,
        taxAdjustment: 0,
        totalDebitAmount: 1000,
        settlementType: 'debit_note_payable_deduction',
        status: 'settled',
        createdBy: 'Admin',
      },
    ];

    const txs: SupplierTransaction[] = [
      {
        id: 'stx_dn',
        supplierId: 'sup_1',
        supplierName: 'Varanasi Looms',
        type: 'debit_note',
        date: '2026-11-15',
        referenceNumber: 'DN-9001',
        amount: 1000,
        notes: 'Vendor return debit note',
        vendorReturnId: 'vr_10',
      },
    ];

    const grouped = groupSupplierLedgerTransactions(txs, returns, 'Rs');
    expect(grouped).toHaveLength(1);
    expect(grouped[0].linkedReturn?.debitNoteNumber).toBe('DN-9001');
    expect(grouped[0].resolvedLineItems).toHaveLength(1);
    expect(grouped[0].resolvedLineItems[0].quantity).toBe(4);
    expect(grouped[0].resolvedLineItems[0].unitCost).toBe(250);
    expect(grouped[0].resolvedLineItems[0].totalCost).toBe(1000);
  });

  it('deeply strips undefined properties before writing to Firestore', () => {
    const raw = {
      id: 'tx_1',
      referenceNumber: 'PB-100',
      optionalField: undefined,
      nested: {
        a: 1,
        b: undefined,
      },
      lineItems: [{ code: 'C1', notes: undefined }],
    };

    const cleaned = stripUndefinedFields(raw);
    expect('optionalField' in cleaned).toBe(false);
    expect('b' in cleaned.nested).toBe(false);
    expect('notes' in cleaned.lineItems[0]).toBe(false);
    expect(cleaned.nested.a).toBe(1);
  });
});

describe('Receipt Font Size Editing, Live Date/Time & Safe Logo HTML', () => {
  it('formats live receipt date and time consistently with 12-hour clock and seconds', () => {
    const sampleDate = new Date(2026, 10, 15, 14, 5, 9); // 15-Nov-2026 02:05:09 PM
    expect(formatLiveReceiptDateTime(sampleDate, true)).toBe('15-Nov-2026 02:05:09 PM');
    expect(formatLiveReceiptDateTime(sampleDate, false)).toBe('15-Nov-2026 02:05 PM');
  });

  it('honors global store and branch-level custom px font sizes in resolveReceiptFontSizes', () => {
    const globalSettings: StoreSettings = {
      ...INITIAL_STORE_SETTINGS,
      receiptBaseFontSizePx: 14,
      receiptTableFontSizePx: 12,
      receiptMetaFontSizePx: 11,
      receiptTotalsFontSizePx: 15,
    };

    const inheritBranch: Location = {
      ...INITIAL_LOCATIONS[0],
      branchSettings: { ...INITIAL_LOCATIONS[0].branchSettings, useCustomReceiptProfile: false },
    };
    expect(resolveReceiptFontSizes(globalSettings, inheritBranch, '80mm', 5)).toEqual({
      basePx: 14,
      tablePx: 12,
      metaPx: 11,
      totalsPx: 15,
    });

    const overrideBranch: Location = {
      ...INITIAL_LOCATIONS[0],
      branchSettings: {
        ...INITIAL_LOCATIONS[0].branchSettings,
        useCustomReceiptProfile: true,
        branchBaseFontSizePx: 13,
        branchTableFontSizePx: 10,
        branchMetaFontSizePx: 9,
        branchTotalsFontSizePx: 16,
      },
    };
    expect(resolveReceiptFontSizes(globalSettings, overrideBranch, '80mm', 5)).toEqual({
      basePx: 13,
      tablePx: 10,
      metaPx: 9,
      totalsPx: 16,
    });
  });

  it('emits custom font sizes and omits empty img src="" tags in generated receipt HTML', () => {
    const settings: StoreSettings = {
      ...INITIAL_STORE_SETTINGS,
      printerLogoUrl: '',
      dashboardLogoUrl: '   ',
      receiptBaseFontSizePx: 15,
      receiptTableFontSizePx: 12,
      receiptTotalsFontSizePx: 16,
    };

    const sampleFabric = sanitizeFabricItem(
      {
        id: 'fab_1',
        name: 'Mulberry Silk',
        code: 'MS-01',
        unit: 'meters',
        retailPrice: 500,
        costPrice: 300,
        taxRatePercent: 0,
      },
      INITIAL_LOCATIONS
    );

    const html = generateReceiptHtml(
      {
        invoiceNumber: 'MFS-01-1001',
        date: formatLiveReceiptDateTime(new Date(2026, 10, 15, 9, 30, 0), true),
        customerName: 'Walk-in Patron',
        items: [
          {
            fabric: sampleFabric,
            quantity: 2,
            unitPrice: 500,
            discountPercent: 0,
            taxRatePercent: 0,
          },
        ],
        subtotal: 1000,
        taxTotal: 0,
        grandTotal: 1000,
      },
      settings,
      INITIAL_LOCATIONS[0]
    );

    expect(html).not.toContain('src=""');
    expect(html).toContain('font-size: 15px');
    expect(html).toContain('15-Nov-2026 09:30:00 AM');
  });
});

describe('Branch Inventory Preservation', () => {
  it('preserves explicit stockByLocation per branch without reverting to hardcoded values', () => {
    const locations = INITIAL_LOCATIONS;
    const item = sanitizeFabricItem(
      {
        id: 'fab_branch_test',
        code: 'BR-TEST-01',
        name: 'Pure Linen',
        stockByLocation: {
          loc_main: 42.5,
          loc_warehouse: 120,
        },
        costPrice: 180,
        retailPrice: 320,
      },
      locations
    );

    expect(item.stockByLocation.loc_main).toBe(42.5);
    expect(item.stockByLocation.loc_warehouse).toBe(120);
    // Unpopulated branches default safely to 0 rather than arbitrary non-zero fallbacks
    locations.forEach((loc) => {
      if (loc.id !== 'loc_main' && loc.id !== 'loc_warehouse') {
        expect(item.stockByLocation[loc.id]).toBe(0);
      }
    });
  });
});
