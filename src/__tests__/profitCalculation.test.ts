import { describe, it, expect } from 'vitest';
import { computePnlMetrics } from '../utils/profitCalculation';
import {
  FabricItem,
  SaleTransaction,
  ReturnExchangeRecord,
  CashTransaction,
} from '../types';

const sampleSilk: FabricItem = {
  id: 'fab_silk',
  code: 'SLK-001',
  barcode: '8901001',
  name: 'Mulberry Silk',
  category: 'Silk',
  weave: 'Plain',
  color: 'Ivory',
  colorHex: '#FFFFF0',
  widthInches: 44,
  gsm: 110,
  rollId: 'R-01',
  batchNumber: 'B-01',
  unit: 'meters',
  costPrice: 100,
  retailPrice: 200,
  wholesalePrice: 160,
  minWholesaleQty: 10,
  taxRatePercent: 5,
  hsnCode: '5007',
  featuredImage: '',
  description: 'Pure mulberry silk test SKU',
  stockByLocation: { loc_main: 100 },
};

const sampleLinen: FabricItem = {
  ...sampleSilk,
  id: 'fab_linen',
  code: 'LIN-002',
  barcode: '8901002',
  name: 'Belgian Linen',
  category: 'Linen',
  costPrice: 80,
  retailPrice: 150,
};

function makeSale(overrides: Partial<SaleTransaction>): SaleTransaction {
  return {
    id: 'sale_1',
    invoiceNumber: 'MFS261113001',
    locationId: 'loc_main',
    customerName: 'Walk-in',
    customerPhone: '',
    date: '2026-11-13 10:00:00',
    items: [],
    subtotal: 0,
    discountTotal: 0,
    taxTotal: 0,
    taxBreakdown: [],
    loyaltyPointsUsed: 0,
    loyaltyDiscount: 0,
    loyaltyPointsEarned: 0,
    grandTotal: 0,
    payments: {
      cash: 0,
      card: 0,
      cheque: 0,
      creditHandExchange: 0,
      upiOnline: 0,
    },
    paymentStatus: 'paid',
    cashierName: 'Cashier',
    ...overrides,
  };
}

describe('computePnlMetrics', () => {
  it('computes Gross Sales - Discounts - Returns = Net Sales and reverses COGS on POS line returns', () => {
    const sale = makeSale({
      id: 'sale_100',
      subtotal: 2000, // 10m Mulberry Silk @ 200
      discountTotal: 100,
      loyaltyDiscount: 50,
      taxTotal: 92.5,
      grandTotal: 1942.5,
      items: [
        {
          fabric: sampleSilk,
          quantity: 10,
          unitPrice: 200,
          discountPercent: 0,
          taxRatePercent: 5,
        },
      ],
    });

    // Customer returns 2m on a POS return/exchange bill (2m * 200 = 400 revenue, 2m * 100 = 200 COGS reversed)
    const posReturnBill = makeSale({
      id: 'sale_101',
      invoiceNumber: 'MFS261113002',
      subtotal: -400,
      grandTotal: -400,
      paymentStatus: 'refunded',
      items: [
        {
          fabric: sampleSilk,
          quantity: 2,
          unitPrice: 200,
          discountPercent: 0,
          taxRatePercent: 0,
          isReturn: true,
        },
      ],
    });

    const cashTxs: CashTransaction[] = [
      {
        id: 'csh_1',
        locationId: 'loc_main',
        date: '2026-11-13',
        type: 'cash_out',
        category: 'petty_cash',
        amount: 120,
        description: 'Tea & courier supplies',
        handledBy: 'Manager',
      },
      {
        // Cash refund out of drawer must NOT be double-counted as an operating expense
        id: 'csh_2',
        locationId: 'loc_main',
        date: '2026-11-13',
        type: 'cash_out',
        category: 'sale',
        amount: 400,
        description: 'POS cash refund',
        handledBy: 'Cashier',
      },
    ];

    const pnl = computePnlMetrics({
      sales: [sale, posReturnBill],
      returns: [],
      fabrics: [sampleSilk, sampleLinen],
      cashTransactions: cashTxs,
    });

    expect(pnl.grossSales).toBe(2000);
    expect(pnl.totalDiscounts).toBe(150);
    expect(pnl.posReturns).toBe(400);
    expect(pnl.totalReturns).toBe(400);
    expect(pnl.netSalesExclTax).toBe(1450); // 2000 - 150 - 400
    expect(pnl.soldCogs).toBe(1000); // 10 * 100
    expect(pnl.returnedCogs).toBe(200); // 2 * 100
    expect(pnl.netCogs).toBe(800);
    expect(pnl.grossProfit).toBe(650); // 1450 - 800
    expect(pnl.operatingExpenses).toBe(120); // Only petty_cash / expense
    expect(pnl.netProfit).toBe(530); // 650 - 120
  });

  it('excludes VOIDED sales and processes standalone Return & Exchange records accurately', () => {
    const validSale = makeSale({
      id: 'sale_200',
      subtotal: 1000,
      grandTotal: 1000,
      items: [
        {
          fabric: sampleSilk,
          quantity: 5,
          unitPrice: 200,
          discountPercent: 0,
          taxRatePercent: 0,
        },
      ],
    });

    const voidedSale = {
      ...makeSale({
        id: 'sale_201',
        paymentStatus: 'VOIDED' as any,
        subtotal: 5000,
        grandTotal: 5000,
        items: [
          {
            fabric: sampleSilk,
            quantity: 25,
            unitPrice: 200,
            discountPercent: 0,
            taxRatePercent: 0,
          },
        ],
      }),
      status: 'VOIDED',
    } as SaleTransaction;

    const standaloneExchange: ReturnExchangeRecord = {
      id: 'ret_1',
      returnNumber: 'RET-001',
      originalInvoiceNumber: 'MFS261113001',
      date: '2026-11-13 11:00:00',
      locationId: 'loc_main',
      customerName: 'Amina',
      type: 'exchange',
      returnedItems: [
        {
          fabricId: sampleSilk.id,
          fabricName: sampleSilk.name,
          fabricCode: sampleSilk.code,
          quantity: 1,
          unitPrice: 200,
          refundAmount: 200,
        },
      ],
      totalRefundValue: 200,
      exchangeItems: [
        {
          fabric: sampleLinen,
          quantity: 2,
          unitPrice: 150,
          discountPercent: 0,
          taxRatePercent: 0,
        },
      ],
      exchangeItemsTotal: 300,
      differenceAmount: 100,
      settlementMethod: 'cash',
      processedBy: 'Cashier',
    };

    const pnl = computePnlMetrics({
      sales: [validSale, voidedSale],
      returns: [standaloneExchange],
      fabrics: [sampleSilk, sampleLinen],
      cashTransactions: [],
    });

    // Gross Sales = 1000 (validSale) + 300 (exchangeItemsTotal) = 1300
    expect(pnl.grossSales).toBe(1300);
    expect(pnl.standaloneReturns).toBe(200);
    expect(pnl.netSalesExclTax).toBe(1100);
    // Sold COGS = 5*100 (silk) + 2*80 (linen) = 660; Returned COGS = 1*100 = 100
    expect(pnl.soldCogs).toBe(660);
    expect(pnl.returnedCogs).toBe(100);
    expect(pnl.netCogs).toBe(560);
    expect(pnl.netProfit).toBe(540);
  });

  it('never double-subtracts loyaltyDiscount whether stored inside legacy POS discountTotal or separately', () => {
    // Case 1: Normalized POS sale (discountTotal = 150 item disc, loyaltyDiscount = 200) -> grandTotal = 1650
    const normalizedPosSale = makeSale({
      id: 'sale_pos_norm',
      subtotal: 2000, // 10m silk @ 200 (COGS = 1000)
      discountTotal: 150,
      loyaltyDiscount: 200,
      taxTotal: 0,
      grandTotal: 1650,
      items: [
        {
          fabric: sampleSilk,
          quantity: 10,
          unitPrice: 200,
          discountPercent: 0,
          discountType: 'fixed',
          discountAmount: 150,
          taxRatePercent: 0,
        },
      ],
    });

    const normPnl = computePnlMetrics({
      sales: [normalizedPosSale],
      returns: [],
      fabrics: [sampleSilk],
      cashTransactions: [],
    });
    expect(normPnl.totalDiscounts).toBe(350);
    expect(normPnl.netSalesExclTax).toBe(1650);
    expect(normPnl.grossProfit).toBe(650); // 1650 - 1000

    // Case 2: Historical POS sale where discountTotal ALREADY baked in loyaltyDiscount (150 + 200 = 350)
    const legacyPosSale = makeSale({
      id: 'sale_pos_legacy',
      subtotal: 2000,
      discountTotal: 350,
      loyaltyDiscount: 200,
      taxTotal: 0,
      grandTotal: 1650,
      items: [
        {
          fabric: sampleSilk,
          quantity: 10,
          unitPrice: 200,
          discountPercent: 0,
          discountType: 'fixed',
          discountAmount: 150,
          taxRatePercent: 0,
        },
      ],
    });

    const legacyPnl = computePnlMetrics({
      sales: [legacyPosSale],
      returns: [],
      fabrics: [sampleSilk],
      cashTransactions: [],
    });
    expect(legacyPnl.totalDiscounts).toBe(350);
    expect(legacyPnl.netSalesExclTax).toBe(1650);
    expect(legacyPnl.grossProfit).toBe(650);
  });
});

