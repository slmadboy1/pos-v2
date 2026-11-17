import { describe, it, expect } from 'vitest';
import { generateBarcodesHtml } from '../utils/printBarcodes';
import { sanitizePosShift, sanitizeSaleTransaction } from '../utils/dbSchemaMigrator';
import { computeSaleItemNetReturnPricing } from '../utils/returnPriceUtils';
import {
  sanitizeFontDataUrl,
  sanitizeFontFamilyName,
  sanitizeFontFormat,
} from '../utils/customFontManager';
import { INITIAL_LOCATIONS, INITIAL_STORE_SETTINGS } from '../data/initialData';
import { CartItem, FabricItem, SaleTransaction } from '../types';

describe('Audit Regression Fixes', () => {
  const sampleFabric: FabricItem = {
    id: 'fab_test_1',
    code: 'SLK-101',
    barcode: '8901234567890',
    name: 'Kanchipuram Pure Silk',
    category: 'Silk',
    weave: 'Jacquard',
    color: 'Crimson Red',
    colorHex: '#991b1b',
    widthInches: 44,
    gsm: 180,
    rollId: 'ROL-101',
    batchNumber: 'B-2026-01',
    unit: 'meters',
    stockByLocation: { loc_main: 50 },
    costPrice: 1200,
    retailPrice: 2400,
    wholesalePrice: 1950,
    minWholesaleQty: 10,
    minStockAlert: 5,
    taxRatePercent: 5,
    hsnCode: '5007',
    featuredImage: '',
    description: 'Handwoven pure mulberry silk test item',
    addedDate: '2026-11-01',
  };

  it('generates Zebra3 barcode labels without TDZ ReferenceError on columnsCount', () => {
    const html = generateBarcodesHtml(
      [{ fabric: sampleFabric, quantity: 3 }],
      {
        preset: 'tag_38x25',
        styleName: 'Zebra3',
        showPrice: true,
        showWidth: false,
        showColor: false,
        showCategory: false,
        showRollBatch: false,
        showHsnCode: false,
        showStoreName: true,
        showBarcodeNumber: true,
      },
      INITIAL_STORE_SETTINGS,
      INITIAL_LOCATIONS[0]
    );

    expect(html).toContain('Kanchipuram Pure Silk');
    expect(html).toContain('8901234567890');
    expect(html).toContain('zebra3-label');
  });

  it('preserves extended PosShift fields and includes nonSaleCashIn in expected cash', () => {
    const shift = sanitizePosShift({
      id: 'shift_01',
      openingFloat: 500,
      cashSales: 1200,
      nonSaleCashIn: 300,
      cashRefunds: 100,
      cashExpenses: 50,
      locationName: 'Main Showroom',
      customShiftTag: 'MORNING_AUDIT',
    } as any);

    // 500 + 1200 + 300 - 100 - 50 = 1850
    expect(shift.expectedCashAtClose).toBe(1850);
    expect(shift.nonSaleCashIn).toBe(300);
    expect((shift as any).locationName).toBe('Main Showroom');
    expect((shift as any).customShiftTag).toBe('MORNING_AUDIT');
  });

  it('preserves refunded and credit_adjusted paymentStatus and custom fields on sanitizeSaleTransaction', () => {
    const refunded = sanitizeSaleTransaction({
      id: 'sale_ref',
      paymentStatus: 'refunded',
      returnedInvoiceRef: 'INV-001',
      customReceiptTag: 'POS_RET',
    });
    const creditAdjusted = sanitizeSaleTransaction({
      id: 'sale_ca',
      paymentStatus: 'credit_adjusted',
      payments: { cash: 0, card: 0, cheque: 0, creditHandExchange: 450, upiOnline: 0 },
    });

    expect(refunded.paymentStatus).toBe('refunded');
    expect(refunded.returnedInvoiceRef).toBe('INV-001');
    expect((refunded as any).customReceiptTag).toBe('POS_RET');
    expect(creditAdjusted.paymentStatus).toBe('credit_adjusted');
    expect(creditAdjusted.payments.creditHandExchange).toBe(450);
  });

  it('allocates bill-level additionalDiscount when computeSaleItemNetReturnPricing receives a cloned CartItem', () => {
    const originalItem: CartItem = {
      fabric: sampleFabric,
      quantity: 2,
      unitPrice: 500,
      discountPercent: 0,
      taxRatePercent: 0,
    };

    const sale: SaleTransaction = {
      id: 'sale_disc_1',
      invoiceNumber: 'MFS261115001',
      locationId: 'loc_main',
      customerName: 'Test Patron',
      customerPhone: '9999999999',
      date: '2026-11-15T10:00:00.000Z',
      items: [originalItem],
      subtotal: 1000,
      discountTotal: 100,
      additionalDiscount: {
        type: 'fixed',
        value: 100,
        amount: 100,
        distributionMethod: 'proportional',
        reason: 'VIP Off',
      },
      taxTotal: 0,
      taxBreakdown: [],
      loyaltyPointsUsed: 0,
      loyaltyDiscount: 0,
      loyaltyPointsEarned: 0,
      grandTotal: 900,
      payments: { cash: 900, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
      paymentStatus: 'paid',
      cashierName: 'Staff',
    };

    // Clone the CartItem so sale.items.indexOf(clonedItem) returns -1
    const clonedItem: CartItem = { ...originalItem, fabric: { ...sampleFabric } };
    const pricing = computeSaleItemNetReturnPricing(sale, clonedItem);

    expect(pricing.allocatedBillDiscount).toBe(100);
    expect(pricing.netLinePaid).toBe(900);
    expect(pricing.netUnitPrice).toBe(450);
  });

  it('sanitizes custom font metadata and blocks CSS/tag injection vectors', () => {
    expect(sanitizeFontFamilyName('Royal Serif; } </style><script>')).toBe('RoyalSerifstylescript');
    expect(sanitizeFontFormat('woff2')).toBe('woff2');
    expect(sanitizeFontFormat("woff2'); } body{display:none")).toBe('truetype');

    const validDataUrl = 'data:font/woff2;base64,d09GMgABAAAAAA==';
    expect(sanitizeFontDataUrl(validDataUrl)).toBe(validDataUrl);
    expect(sanitizeFontDataUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeFontDataUrl('data:text/html;base64,PHNjcmlwdD4=')).toBe('');
    expect(sanitizeFontDataUrl("data:font/ttf;base64,AAAA');}</style>")).toBe('');
  });
});
