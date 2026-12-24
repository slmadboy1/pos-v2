import { describe, it, expect } from 'vitest';
import {
  computeManagementIntelligence,
  DEFAULT_ALERT_THRESHOLDS,
  resolveIntelligencePermissions,
  type IntelligenceDatasetInput,
} from '../server/managementIntelligenceEngine';
import {
  normalizeStoredSaleChannel,
  resolveAuthoritativeSaleChannel,
  SaleValidationSecurityError,
} from '../server/saleSecurityEngine';
import { readFileSync } from 'fs';
import { resolve } from 'path';

function buildFixtureDataset(): IntelligenceDatasetInput {
  return {
    locations: [
      { id: 'loc_colombo', name: 'Colombo Flagship' },
      { id: 'loc_kandy', name: 'Kandy Branch' },
    ],
    fabrics: [
      {
        id: 'fab_aviana',
        name: 'Aviana Maxi Dress',
        code: 'AV-001',
        category: 'Dresses',
        brand: 'Haniffas Studio',
        costPrice: 1000,
        retailPrice: 2500,
        wholesalePrice: 1800,
        stockByLocation: { loc_colombo: 12, loc_kandy: 4 },
        variants: [
          { id: 'v_blk_m', color: 'Black', colorHex: '#000000', size: 'M', sku: 'AV-BLK-M', stockByLocation: { loc_colombo: 3, loc_kandy: 0 } },
          { id: 'v_blk_xl', color: 'Black', colorHex: '#000000', size: 'XL', sku: 'AV-BLK-XL', stockByLocation: { loc_colombo: 5, loc_kandy: 2 } },
          { id: 'v_red_l', color: 'Crimson', colorHex: '#b91c1c', size: 'L', sku: 'AV-RED-L', stockByLocation: { loc_colombo: 4, loc_kandy: 2 } },
        ],
      },
      {
        id: 'fab_silk',
        name: 'Pure Silk Saree',
        code: 'SK-002',
        category: 'Sarees',
        brand: 'Royal Loom',
        costPrice: 4000,
        retailPrice: 4500,
        wholesalePrice: 4200,
        stockByLocation: { loc_colombo: 0, loc_kandy: 0 },
        variants: [],
      },
    ],
    sales: [
      // Current period retail sale (Colombo)
      {
        id: 's_ret_1',
        invoiceNumber: 'INV-1001',
        locationId: 'loc_colombo',
        date: '2026-12-10 10:15:00',
        saleChannel: 'RETAIL',
        customerId: 'cust_r1',
        customerName: 'Amina Perera',
        cashierName: 'Nadeesha',
        subtotal: 5000,
        discountTotal: 500,
        taxTotal: 0,
        grandTotal: 4500,
        costOfGoodsSold: 2000,
        payments: { cash: 3000, card: 1500 },
        items: [
          {
            fabricId: 'fab_aviana',
            selectedVariantId: 'v_blk_xl',
            quantity: 2,
            unitPrice: 2500,
            unitCost: 1000,
            totalPrice: 5000,
            color: 'Black',
            size: 'XL',
          },
        ],
      },
      // Current period wholesale sale (Colombo)
      {
        id: 's_whs_1',
        invoiceNumber: 'INV-1002',
        locationId: 'loc_colombo',
        date: '2026-12-12 14:30:00',
        saleChannel: 'WHOLESALE',
        customerId: 'cust_w1',
        customerName: 'Lanka Textiles Ltd',
        cashierName: 'Riyas',
        subtotal: 18000,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 18000,
        costOfGoodsSold: 10000,
        payments: { bank: 8000, credit: 10000 },
        items: [
          {
            fabricId: 'fab_aviana',
            selectedVariantId: 'v_blk_m',
            quantity: 10,
            unitPrice: 1800,
            unitCost: 1000,
            totalPrice: 18000,
            pricingTierApplied: 'wholesale',
            color: 'Black',
            size: 'M',
          },
        ],
      },
      // Historical untagged sale — MUST remain UNKNOWN (never silently RETAIL)
      {
        id: 's_hist_1',
        invoiceNumber: 'INV-0900',
        locationId: 'loc_colombo',
        date: '2026-12-05 11:00:00',
        // saleChannel intentionally missing
        customerId: 'cust_r2',
        customerName: 'Legacy Buyer',
        cashierName: 'Nadeesha',
        subtotal: 4500,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 4500,
        costOfGoodsSold: 4000,
        payments: { cash: 4500 },
        items: [
          {
            fabricId: 'fab_silk',
            quantity: 1,
            unitPrice: 4500,
            unitCost: 4000,
            totalPrice: 4500,
          },
        ],
      },
      // Kandy branch sale (for branch isolation tests)
      {
        id: 's_kandy_1',
        invoiceNumber: 'INV-K201',
        locationId: 'loc_kandy',
        date: '2026-12-15 16:00:00',
        saleChannel: 'RETAIL',
        customerId: 'cust_k1',
        customerName: 'Kandy Walk-in',
        cashierName: 'Fathima',
        subtotal: 2500,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 2500,
        costOfGoodsSold: 1000,
        payments: { card: 2500 },
        items: [
          {
            fabricId: 'fab_aviana',
            selectedVariantId: 'v_blk_xl',
            quantity: 1,
            unitPrice: 2500,
            unitCost: 1000,
            totalPrice: 2500,
            color: 'Black',
            size: 'XL',
          },
        ],
      },
      // Previous period retail sale (November 2026) for period-over-period delta
      {
        id: 's_prev_1',
        invoiceNumber: 'INV-0800',
        locationId: 'loc_colombo',
        date: '2026-11-10 12:00:00',
        saleChannel: 'RETAIL',
        subtotal: 10000,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 10000,
        costOfGoodsSold: 5000,
        payments: { cash: 10000 },
        items: [
          {
            fabricId: 'fab_aviana',
            quantity: 4,
            unitPrice: 2500,
            unitCost: 1000,
            totalPrice: 10000,
          },
        ],
      },
    ],
    returns: [
      // Return linked to wholesale sale — inherits WHOLESALE channel and MUST NOT be double-counted
      {
        id: 'ret_w1',
        returnNumber: 'RET-001',
        originalSaleId: 's_whs_1',
        originalInvoiceNumber: 'INV-1002',
        locationId: 'loc_colombo',
        date: '2026-12-13 09:00:00',
        totalRefundValue: 1800,
        returnedItems: [
          {
            fabricId: 'fab_aviana',
            quantity: 1,
            unitPrice: 1800,
            unitCost: 1000,
            refundAmount: 1800,
          },
        ],
      },
    ],
    customers: [
      { id: 'cust_r1', name: 'Amina Perera', phone: '0771112222', type: 'RETAIL' },
      { id: 'cust_w1', name: 'Lanka Textiles Ltd', phone: '0112223333', type: 'WHOLESALE', outstandingBalance: 10000, creditLimit: 25000 },
    ],
    customerCreditAccounts: [
      {
        customerId: 'cust_w1',
        outstandingBalance: 10000,
        creditLimit: 25000,
        creditPeriodDays: 30,
        lastPaymentDate: '2026-10-01', // overdue > 30 days
      },
    ],
    suppliers: [
      { id: 'sup_1', name: 'Kandy Fabrics Mill', locationId: 'loc_colombo', outstandingPayable: 45000 },
    ],
    supplierInvoices: [
      { id: 'sinv_1', locationId: 'loc_colombo', balanceDue: 45000, dueDate: '2026-11-15' },
    ],
    bankAccounts: [
      { id: 'bank_1', locationId: 'loc_colombo', currentBalance: 250000 },
    ],
    cashTransactions: [
      { id: 'ctx_1', locationId: 'loc_colombo', date: '2026-12-10', type: 'cash_in', amount: 3000 },
      { id: 'ctx_2', locationId: 'loc_colombo', date: '2026-12-10', type: 'cash_out', amount: 500 },
    ],
    posShifts: [
      {
        id: 'sh_1',
        locationId: 'loc_colombo',
        status: 'closed',
        expectedCashAtClose: 10000,
        closingCashCounted: 9200, // -800 variance > 500 threshold
      },
    ],
    journalEntries: [
      // In-period GL entry
      { id: 'je_in', locationId: 'loc_colombo', postingDate: '2026-12-10', status: 'posted', saleChannel: 'RETAIL' },
      // Out-of-period GL entry — MUST NOT leak into December 4xxx/5xxx totals
      { id: 'je_out', locationId: 'loc_colombo', postingDate: '2026-10-01', status: 'posted', saleChannel: 'RETAIL' },
    ],
    journalLines: [
      { journalEntryId: 'je_in', accountCode: '4000', debit: 0, credit: 4500 },
      { journalEntryId: 'je_in', accountCode: '5000', debit: 2000, credit: 0 },
      { journalEntryId: 'je_in', accountCode: '1010', debit: 4500, credit: 0 },
      { journalEntryId: 'je_out', accountCode: '4000', debit: 0, credit: 999999 },
      { journalEntryId: 'je_out', accountCode: '5000', debit: 555555, credit: 0 },
    ],
  };
}

describe('V19 Management Intelligence & Retail/Wholesale Security', () => {
  it('validates saleChannel authoritatively and treats missing historical values as UNKNOWN', () => {
    expect(normalizeStoredSaleChannel(undefined)).toBe('UNKNOWN');
    expect(normalizeStoredSaleChannel(null)).toBe('UNKNOWN');
    expect(normalizeStoredSaleChannel('')).toBe('UNKNOWN');
    expect(normalizeStoredSaleChannel('invalid_value')).toBe('UNKNOWN');
    expect(normalizeStoredSaleChannel('retail')).toBe('RETAIL');
    expect(normalizeStoredSaleChannel('WHOLESALE')).toBe('WHOLESALE');

    expect(resolveAuthoritativeSaleChannel({ saleChannel: 'wholesale' }, [])).toBe('WHOLESALE');
    expect(resolveAuthoritativeSaleChannel({ saleType: 'wholesale' }, [])).toBe('WHOLESALE');
    expect(resolveAuthoritativeSaleChannel({}, [{ pricingTierApplied: 'wholesale' }])).toBe('WHOLESALE');
    expect(resolveAuthoritativeSaleChannel({}, [])).toBe('RETAIL');

    expect(() => resolveAuthoritativeSaleChannel({ saleChannel: 'CRYPTO_DIRECT' }, [])).toThrow(
      SaleValidationSecurityError
    );
  });

  it('computes accurate Retail vs Wholesale vs Unknown splits without double-counting returns', () => {
    const res = computeManagementIntelligence({
      dataset: buildFixtureDataset(),
      filters: {
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        branchId: '',
        channel: 'ALL',
      },
      role: 'super_admin',
      authorizedBranchId: '',
      nowIso: '2026-12-24T00:00:00.000Z',
    });

    expect(res.meta.historicalUnknownCount).toBe(1);
    expect(res.meta.historicalUnknownSales).toBe(4500);

    const rvw = res.retailVsWholesale!;
    expect(rvw.retail.grossSales).toBe(7500); // 5000 + 2500
    expect(rvw.retail.discounts).toBe(500);
    expect(rvw.retail.netSales).toBe(7000);
    expect(rvw.retail.cogs).toBe(3000);
    expect(rvw.retail.grossProfit).toBe(4000);

    expect(rvw.wholesale.grossSales).toBe(18000);
    expect(rvw.wholesale.returns).toBe(1800); // single-counted return!
    expect(rvw.wholesale.netSales).toBe(16200);
    expect(rvw.wholesale.cogs).toBe(9000); // 10000 sold COGS - 1000 returned COGS
    expect(rvw.wholesale.grossProfit).toBe(7200);

    expect(rvw.unknown.grossSales).toBe(4500);
    expect(rvw.unknown.transactions).toBe(1);

    // Ensure returnsAndDiscounts matches channel totals with zero double-counting
    expect(res.returnsAndDiscounts!.wholesaleReturns).toBe(1800);
    expect(res.returnsAndDiscounts!.returnValue).toBe(1800);
  });

  it('scopes GL 4xxx/5xxx strictly to selected period (no out-of-period leakage)', () => {
    const res = computeManagementIntelligence({
      dataset: buildFixtureDataset(),
      filters: {
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        branchId: '',
        channel: 'ALL',
      },
      role: 'super_admin',
      authorizedBranchId: '',
      nowIso: '2026-12-24T00:00:00.000Z',
    });

    expect(res.accountingOverview?.source).toBe('gl_ledger');
    expect(res.accountingOverview?.revenue).toBe(4500);
    expect(res.accountingOverview?.cogs).toBe(2000);
    expect(res.accountingOverview?.grossProfit).toBe(2500);
  });

  it('strictly redacts cost, margin, supplier, GL, and cross-branch data for cashier', () => {
    const perms = resolveIntelligencePermissions('cashier');
    expect(perms.canViewProfitAndCost).toBe(false);
    expect(perms.canViewTreasuryAndSuppliers).toBe(false);
    expect(perms.canViewAccounting).toBe(false);
    expect(perms.canViewBranchComparison).toBe(false);
    expect(perms.canViewInventoryValuation).toBe(false);

    const res = computeManagementIntelligence({
      dataset: buildFixtureDataset(),
      filters: {
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        branchId: '',
        channel: 'ALL',
      },
      role: 'cashier',
      authorizedBranchId: 'loc_colombo',
      nowIso: '2026-12-24T00:00:00.000Z',
    });

    expect(res.profitIntelligence).toBeNull();
    expect(res.accountingOverview).toBeNull();
    expect(res.retailVsWholesale).toBeNull();
    expect(res.branchPerformance).toEqual([]);
    expect(res.inventoryIntelligence).toBeNull();

    const grossProfitKpi = res.kpis.find((k) => k.key === 'grossProfit');
    expect(grossProfitKpi?.restricted).toBe(true);
    expect(grossProfitKpi?.value).toBeNull();

    const marginKpi = res.kpis.find((k) => k.key === 'grossMargin');
    expect(marginKpi?.restricted).toBe(true);
    expect(marginKpi?.value).toBeNull();

    const stockValKpi = res.kpis.find((k) => k.key === 'stockValue');
    expect(stockValKpi?.restricted).toBe(true);

    // Branch isolation: Kandy sale (2500) must NOT leak into Colombo cashier's total
    const txKpi = res.kpis.find((k) => k.key === 'transactions');
    expect(txKpi?.value).toBe(3); // retail_1, whs_1, hist_1 (all loc_colombo)
    for (const prod of res.productPerformance) {
      expect(prod.cogs).toBeNull();
      expect(prod.grossProfit).toBeNull();
      expect(prod.marginPercent).toBeNull();
    }
  });

  it('produces Color × Size textile breakdowns and detects unsold variants', () => {
    const res = computeManagementIntelligence({
      dataset: buildFixtureDataset(),
      filters: {
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        branchId: 'loc_colombo',
        channel: 'ALL',
      },
      role: 'super_admin',
      authorizedBranchId: '',
      nowIso: '2026-12-24T00:00:00.000Z',
    });

    const aviana = res.textileAnalytics?.products.find((p) => p.productId === 'fab_aviana');
    expect(aviana).toBeTruthy();
    expect(aviana?.unsoldVariants.some((u) => u.color === 'Crimson' && u.size === 'L')).toBe(true);
    expect(res.textileAnalytics?.bestSizes[0].size).toBe('M');
    expect(res.textileAnalytics?.bestColors[0].color).toBe('Black');
  });

  it('fires threshold-driven Attention Required alerts accurately', () => {
    const res = computeManagementIntelligence({
      dataset: buildFixtureDataset(),
      filters: {
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        branchId: 'loc_colombo',
        channel: 'ALL',
      },
      role: 'super_admin',
      authorizedBranchId: '',
      nowIso: '2026-12-24T00:00:00.000Z',
    });

    const types = new Set(res.alerts.map((a) => a.type));
    expect(types.has('out_of_stock')).toBe(true);
    expect(types.has('overdue_customer')).toBe(true);
    expect(types.has('overdue_supplier')).toBe(true);
    expect(types.has('cash_variance')).toBe(true);
    expect(res.meta.thresholds).toEqual(DEFAULT_ALERT_THRESHOLDS);
  });

  it('locks saleChannel in PROTECTED_SALE_FIELDS against client tampering', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/server/firestoreErpEngine.ts'), 'utf8');
    expect(src).toMatch(/PROTECTED_SALE_FIELDS[\s\S]*'saleChannel'/);
  });

  it('guarantees MySQL vs Firestore backend parity and handles 2,500+ sales fast', () => {
    const base = buildFixtureDataset();
    // Simulate MySQL JSON-stringified columns vs Firestore native objects
    const mysqlShaped: IntelligenceDatasetInput = {
      ...base,
      sales: base.sales.map((s) => ({
        ...s,
        items: JSON.stringify(s.items),
        payments: JSON.stringify(s.payments),
      })),
      returns: base.returns.map((r) => ({
        ...r,
        returnedItems: JSON.stringify(r.returnedItems),
      })),
      fabrics: base.fabrics.map((f) => ({
        ...f,
        stockByLocation: JSON.stringify(f.stockByLocation),
        variants: JSON.stringify(f.variants),
      })),
    };

    const filters = {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      branchId: '',
      channel: 'ALL' as const,
    };

    const rFirestore = computeManagementIntelligence({
      dataset: base,
      filters,
      role: 'super_admin',
      authorizedBranchId: '',
      nowIso: '2026-12-24T00:00:00.000Z',
    });
    const rMysql = computeManagementIntelligence({
      dataset: mysqlShaped,
      filters,
      role: 'super_admin',
      authorizedBranchId: '',
      nowIso: '2026-12-24T00:00:00.000Z',
    });

    expect(rMysql.kpis).toEqual(rFirestore.kpis);
    expect(rMysql.retailVsWholesale).toEqual(rFirestore.retailVsWholesale);
    expect(rMysql.profitIntelligence).toEqual(rFirestore.profitIntelligence);
    expect(rMysql.accountingOverview).toEqual(rFirestore.accountingOverview);

    // Performance smoke test: 2,500 sales
    const bigSales = Array.from({ length: 2500 }, (_, i) => ({
      id: `perf_${i}`,
      invoiceNumber: `INV-P${i}`,
      locationId: i % 2 === 0 ? 'loc_colombo' : 'loc_kandy',
      date: `2026-12-${String((i % 28) + 1).padStart(2, '0')} ${String(i % 24).padStart(2, '0')}:00:00`,
      saleChannel: i % 3 === 0 ? 'WHOLESALE' : 'RETAIL',
      subtotal: 2500,
      discountTotal: 0,
      taxTotal: 0,
      grandTotal: 2500,
      costOfGoodsSold: 1000,
      payments: { cash: 2500 },
      items: [{ fabricId: 'fab_aviana', quantity: 1, unitPrice: 2500, unitCost: 1000, totalPrice: 2500 }],
    }));
    const t0 = Date.now();
    const bigRes = computeManagementIntelligence({
      dataset: { ...base, sales: bigSales },
      filters,
      role: 'super_admin',
      authorizedBranchId: '',
      nowIso: '2026-12-24T00:00:00.000Z',
    });
    const elapsedMs = Date.now() - t0;
    expect(bigRes.retailVsWholesale?.total.transactions).toBe(2500);
    expect(elapsedMs).toBeLessThan(1500);
  });
});
