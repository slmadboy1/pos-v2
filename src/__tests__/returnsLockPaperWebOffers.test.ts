import { describe, it, expect } from 'vitest';
import {
  computeSaleReturnStatus,
  validateBillReturnQuantities,
} from '../utils/returnPriceUtils';
import {
  resolveDocumentPaperProfile,
  buildAdaptiveDocumentCss,
  DOCUMENT_PAPER_SECTIONS,
} from '../utils/documentPaperUtils';
import { filterWebOfferProductsForTerminal } from '../utils/productInventoryUtils';
import {
  generateReturnVoucherSlipHtml,
  generatePartyBalancesStatementHtml,
} from '../utils/printDocumentGenerators';
import { INITIAL_STORE_SETTINGS } from '../data/initialData';
import {
  FabricItem,
  Location,
  ReturnExchangeRecord,
  ReturnVoucher,
  SaleTransaction,
  StoreSettings,
} from '../types';

const makeLocations = (): Location[] => [
  { id: 'loc_mfs', name: 'Main Showroom', code: 'MFS-01', type: 'showroom', address: 'Colombo', phone: '011', taxNumber: 'T1' },
  { id: 'loc_kky', name: 'Kattankudy Branch', code: 'KKY-02', type: 'showroom', address: 'KKY', phone: '065', taxNumber: 'T2' },
];

const makeFabric = (id: string, stockByLocation: Record<string, number>, isOfferItem = false): FabricItem => ({
  id,
  code: `SKU-${id}`,
  barcode: `BAR-${id}`,
  name: `Product ${id}`,
  category: 'Silk',
  weave: 'Plain',
  color: 'Ivory',
  colorHex: '#fffff0',
  widthInches: 44,
  gsm: 180,
  rollId: `R-${id}`,
  batchNumber: 'B1',
  unit: 'meters',
  costPrice: 500,
  retailPrice: 900,
  wholesalePrice: 700,
  minWholesaleQty: 5,
  taxRatePercent: 0,
  hsnCode: '5007',
  featuredImage: '',
  description: '',
  minStockAlert: 2,
  stockByLocation,
  isOfferItem,
  offerDiscountPercent: isOfferItem ? 15 : 0,
});

const makeSale = (overrides: Partial<SaleTransaction> = {}): SaleTransaction => ({
  id: 'sale_1',
  invoiceNumber: 'MFS261110001',
  locationId: 'loc_mfs',
  customerName: 'Amina',
  customerPhone: '0771234567',
  date: '2026-11-10 10:30:00',
  items: [
    {
      fabric: makeFabric('f1', { loc_mfs: 10, loc_kky: 0 }),
      quantity: 3,
      unitPrice: 900,
      discountPercent: 0,
      discountType: 'percent',
      discountAmount: 0,
      taxRatePercent: 0,
    },
    {
      fabric: makeFabric('f2', { loc_mfs: 5, loc_kky: 5 }),
      quantity: 2,
      unitPrice: 500,
      discountPercent: 0,
      discountType: 'percent',
      discountAmount: 0,
      taxRatePercent: 0,
      selectedVariantId: 'var_red_s',
      selectedVariantColor: 'Red',
      selectedVariantSize: 'S',
    },
  ],
  subtotal: 3700,
  discountTotal: 0,
  taxTotal: 0,
  taxBreakdown: [],
  loyaltyPointsUsed: 0,
  loyaltyDiscount: 0,
  loyaltyPointsEarned: 0,
  grandTotal: 3700,
  payments: { cash: 3700, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
  paymentStatus: 'paid',
  cashierName: 'Cashier 1',
  returnStatus: 'none',
  ...overrides,
});

describe('Anti-Double-Return Guard (Same-Branch & Cross-Branch)', () => {
  const locations = makeLocations();

  it('tracks partial returns across same branch and blocks exceeding remaining quantity', () => {
    const sale = makeSale();
    const priorReturn: ReturnExchangeRecord = {
      id: 'ret_1',
      returnNumber: 'RET-2610001',
      originalSaleId: 'sale_1',
      originalInvoiceNumber: 'MFS261110001',
      date: '2026-11-11 11:00',
      type: 'cash_refund',
      customerName: 'Amina',
      customerPhone: '0771234567',
      returnedItems: [
        {
          fabricId: 'f1',
          fabricName: 'Product f1',
          fabricCode: 'SKU-f1',
          quantity: 2,
          unitPrice: 900,
          refundAmount: 1800,
        },
      ],
      totalRefundValue: 1800,
      differenceAmount: -1800,
      settlementMethod: 'cash',
      processedBy: 'Cashier 1',
      locationId: 'loc_mfs',
      restockedLocationId: 'loc_mfs',
      restockedLocationName: 'Main Showroom',
    };

    const status = computeSaleReturnStatus({
      sale,
      allSales: [sale],
      returns: [priorReturn],
      returnVouchers: [],
      locations,
    });

    expect(status.lineStatuses[0].alreadyReturnedQty).toBe(2);
    expect(status.lineStatuses[0].remainingReturnableQty).toBe(1);
    expect(status.lineStatuses[0].isFullyReturned).toBe(false);
    expect(status.isBillFullyReturned).toBe(false);

    // Trying to return 2 more when only 1 remains should fail
    const overCheck = validateBillReturnQuantities({
      sale,
      requestedItems: [{ fabricId: 'f1', quantity: 2 }],
      allSales: [sale],
      returns: [priorReturn],
      returnVouchers: [],
      locations,
    });
    expect(overCheck.valid).toBe(false);
    expect(overCheck.error).toContain('Only 1 remaining');

    // Returning remaining 1 is allowed
    const validCheck = validateBillReturnQuantities({
      sale,
      requestedItems: [{ fabricId: 'f1', quantity: 1 }],
      allSales: [sale],
      returns: [priorReturn],
      returnVouchers: [],
      locations,
    });
    expect(validCheck.valid).toBe(true);
  });

  it('blocks second return at ANY other branch (cross-branch) without double-counting linked voucher + return record', () => {
    const sale = makeSale();
    const voucher: ReturnVoucher = {
      id: 'rv_1',
      voucherNumber: 'RV-KKY261111001',
      barcode: 'RV-KKY261111001',
      originLocationId: 'loc_kky',
      originLocationName: 'Kattankudy Branch',
      originBranchCode: 'KKY',
      originalSaleId: 'sale_1',
      originalInvoiceNumber: 'MFS261110001',
      customerName: 'Amina',
      returnedItems: [
        {
          fabricId: 'f1',
          fabricName: 'Product f1',
          fabricCode: 'SKU-f1',
          quantity: 3,
          unit: 'meters',
          unitPrice: 900,
          refundSubtotal: 2700,
        },
      ],
      totalCreditAmount: 2700,
      remainingBalance: 2700,
      status: 'active',
      issuedAt: '2026-11-11T10:00:00Z',
      issuedDate: '2026-11-11',
      issuedBy: 'KKY Staff',
      returnRecordId: 'ret_rv_1',
      redemptions: [],
    };
    const linkedReturn: ReturnExchangeRecord = {
      id: 'ret_rv_1',
      returnNumber: 'RET-2611002',
      originalSaleId: 'sale_1',
      originalInvoiceNumber: 'MFS261110001',
      date: '2026-11-11 10:00',
      type: 'deferred_voucher',
      customerName: 'Amina',
      returnedItems: [
        {
          fabricId: 'f1',
          fabricName: 'Product f1',
          fabricCode: 'SKU-f1',
          quantity: 3,
          unitPrice: 900,
          refundAmount: 2700,
        },
      ],
      totalRefundValue: 2700,
      differenceAmount: 0,
      settlementMethod: 'return_voucher',
      returnVoucherId: 'rv_1',
      returnVoucherNumber: 'RV-KKY261111001',
      processedBy: 'KKY Staff',
      locationId: 'loc_kky',
      restockedLocationId: 'loc_kky',
      restockedLocationName: 'Kattankudy Branch',
    };

    const status = computeSaleReturnStatus({
      sale,
      allSales: [sale],
      returns: [linkedReturn],
      returnVouchers: [voucher],
      locations,
    });

    // Deduplicated: 3 returned (not 6!), 0 remaining
    expect(status.lineStatuses[0].alreadyReturnedQty).toBe(3);
    expect(status.lineStatuses[0].remainingReturnableQty).toBe(0);
    expect(status.lineStatuses[0].isFullyReturned).toBe(true);
    expect(status.lineStatuses[0].historyRefs[0].branchName).toBe('Kattankudy Branch');

    // Trying to return f1 again at Main Showroom must be blocked
    const dupCheck = validateBillReturnQuantities({
      sale,
      requestedItems: [{ fabricId: 'f1', quantity: 1 }],
      allSales: [sale],
      returns: [linkedReturn],
      returnVouchers: [voucher],
      locations,
    });
    expect(dupCheck.valid).toBe(false);
    expect(dupCheck.error).toContain('already been fully returned');

    // Variant item f2 (2 remaining) is still returnable
    const variantCheck = validateBillReturnQuantities({
      sale,
      requestedItems: [{ fabricId: 'f2', variantId: 'var_red_s', quantity: 2 }],
      allSales: [sale],
      returns: [linkedReturn],
      returnVouchers: [voucher],
      locations,
    });
    expect(variantCheck.valid).toBe(true);
  });

  it('catches inline POS cart return sales and ignores voided vouchers', () => {
    const sale = makeSale();
    const posReturnSale = makeSale({
      id: 'sale_2',
      invoiceNumber: 'KKY261112001',
      locationId: 'loc_kky',
      returnedInvoiceRef: 'MFS261110001',
      items: [
        {
          fabric: makeFabric('f2', { loc_mfs: 5, loc_kky: 5 }),
          quantity: 2,
          unitPrice: 500,
          discountPercent: 0,
          discountType: 'percent',
          discountAmount: 0,
          taxRatePercent: 0,
          selectedVariantId: 'var_red_s',
          isReturn: true,
          returnSourceInvoice: 'MFS261110001',
        },
      ],
    });
    const voidedVoucher: ReturnVoucher = {
      id: 'rv_void',
      voucherNumber: 'RV-MFS261112009',
      barcode: 'RV-MFS261112009',
      originLocationId: 'loc_mfs',
      originLocationName: 'Main Showroom',
      originBranchCode: 'MFS',
      originalSaleId: 'sale_1',
      originalInvoiceNumber: 'MFS261110001',
      customerName: 'Amina',
      returnedItems: [
        {
          fabricId: 'f1',
          fabricName: 'Product f1',
          fabricCode: 'SKU-f1',
          quantity: 3,
          unit: 'meters',
          unitPrice: 900,
          refundSubtotal: 2700,
        },
      ],
      totalCreditAmount: 2700,
      remainingBalance: 2700,
      status: 'voided',
      issuedAt: '2026-11-12T10:00:00Z',
      issuedDate: '2026-11-12',
      issuedBy: 'Admin',
      redemptions: [],
    };

    const status = computeSaleReturnStatus({
      sale,
      allSales: [sale, posReturnSale],
      returns: [],
      returnVouchers: [voidedVoucher],
      locations,
    });

    // f1 was only on a voided voucher -> still 3 remaining
    expect(status.lineStatuses[0].remainingReturnableQty).toBe(3);
    // f2 was returned via POS inline return at KKY -> 0 remaining
    expect(status.lineStatuses[1].remainingReturnableQty).toBe(0);
    expect(status.lineStatuses[1].isFullyReturned).toBe(true);
  });
});

describe('POS Web Offers Strict Branch Product Isolation', () => {
  const fMainOnly = makeFabric('m1', { loc_mfs: 12, loc_kky: 0 }, true);
  const fKkyOnly = makeFabric('k1', { loc_mfs: 0, loc_kky: 8 }, true);
  const fBoth = makeFabric('b1', { loc_mfs: 4, loc_kky: 6 }, false);
  const allProducts = [fMainOnly, fKkyOnly, fBoth];

  it('restricts branch_admin and cashier strictly to their branch stocked products', () => {
    const kkyAdminVisible = filterWebOfferProductsForTerminal({
      fabrics: allProducts,
      operationalLocationId: 'loc_kky',
      isGlobalLocation: false,
      userRole: 'branch_admin',
    });
    expect(kkyAdminVisible.map((f) => f.id)).toEqual(['k1', 'b1']);

    const mfsCashierVisible = filterWebOfferProductsForTerminal({
      fabrics: allProducts,
      operationalLocationId: 'loc_mfs',
      isGlobalLocation: false,
      userRole: 'cashier',
    });
    expect(mfsCashierVisible.map((f) => f.id)).toEqual(['m1', 'b1']);
  });

  it('restricts super_admin when inspecting a specific branch, and shows all ONLY in global branch mode', () => {
    const superAdminScopedToKky = filterWebOfferProductsForTerminal({
      fabrics: allProducts,
      operationalLocationId: 'loc_kky',
      isGlobalLocation: false,
      userRole: 'super_admin',
    });
    expect(superAdminScopedToKky.map((f) => f.id)).toEqual(['k1', 'b1']);

    const superAdminGlobal = filterWebOfferProductsForTerminal({
      fabrics: allProducts,
      operationalLocationId: 'GLOBAL_ALL_BRANCHES',
      isGlobalLocation: true,
      userRole: 'super_admin',
    });
    expect(superAdminGlobal.map((f) => f.id)).toEqual(['m1', 'k1', 'b1']);
  });
});

describe('Unified Document Paper Settings (RV, Ledgers, Reports & Receipts)', () => {
  it('resolves per-section settings and branch overrides across thermal and sheet formats', () => {
    expect(DOCUMENT_PAPER_SECTIONS.map((s) => s.key)).toEqual([
      'posReceipt',
      'returnVoucher',
      'ledgers',
      'reports',
      'operations',
    ]);

    const customSettings: StoreSettings = {
      ...INITIAL_STORE_SETTINGS,
      receiptPaperSize: 'thermal_80mm',
      documentPaperSettings: {
        posReceipt: { paperSize: 'inherit', orientation: 'auto', showStoreHeader: true, compactMode: false },
        returnVoucher: { paperSize: 'thermal_58mm', orientation: 'portrait', showStoreHeader: true, compactMode: true },
        ledgers: { paperSize: 'a5_landscape', orientation: 'landscape', showStoreHeader: true, compactMode: false },
        reports: { paperSize: 'a4_standard', orientation: 'landscape', showStoreHeader: true, compactMode: false },
        operations: { paperSize: 'a4_standard', orientation: 'portrait', showStoreHeader: false, compactMode: true },
      },
    };

    const rvProfile = resolveDocumentPaperProfile(customSettings, 'returnVoucher');
    expect(rvProfile.is58mm).toBe(true);
    expect(rvProfile.pageCssSize).toBe('58mm auto');
    expect(rvProfile.containerWidthCss).toBe('52mm');

    const ledgerProfile = resolveDocumentPaperProfile(customSettings, 'ledgers');
    expect(ledgerProfile.isA5).toBe(true);
    expect(ledgerProfile.pageCssSize).toBe('A5 landscape');

    const branchWithOverride: Location = {
      ...makeLocations()[0],
      branchSettings: {
        useCustomReceiptProfile: true,
        branchDocumentPaperSettings: {
          ledgers: { paperSize: 'thermal_80mm', orientation: 'portrait', showStoreHeader: true, compactMode: true },
        },
      },
    };
    const branchLedgerProfile = resolveDocumentPaperProfile(customSettings, 'ledgers', branchWithOverride);
    expect(branchLedgerProfile.is80mm).toBe(true);
    expect(branchLedgerProfile.isThermal).toBe(true);

    const adaptiveCss = buildAdaptiveDocumentCss(branchLedgerProfile);
    expect(adaptiveCss).toContain('@page { size: 80mm auto;');
    expect(adaptiveCss).toContain('max-width: 74mm');
  });

  it('injects configured RV and Ledger paper profiles into generated HTML documents', () => {
    const settings: StoreSettings = {
      ...INITIAL_STORE_SETTINGS,
      documentPaperSettings: {
        ...INITIAL_STORE_SETTINGS.documentPaperSettings,
        returnVoucher: { paperSize: 'thermal_58mm', orientation: 'portrait', showStoreHeader: true, compactMode: true },
        ledgers: { paperSize: 'a5_landscape', orientation: 'landscape', showStoreHeader: true, compactMode: false },
      },
    };

    const rvHtml = generateReturnVoucherSlipHtml(
      {
        id: 'rv_test',
        voucherNumber: 'RV-MFS261110001',
        barcode: 'RV-MFS261110001',
        originLocationId: 'loc_mfs',
        originLocationName: 'Main Showroom',
        originBranchCode: 'MFS',
        customerName: 'Test Buyer',
        returnedItems: [
          {
            fabricId: 'f1',
            fabricName: 'Silk Roll',
            fabricCode: 'SLK-1',
            quantity: 2,
            unit: 'meters',
            unitPrice: 500,
            refundSubtotal: 1000,
          },
        ],
        totalCreditAmount: 1000,
        remainingBalance: 1000,
        status: 'active',
        issuedAt: '2026-11-10T10:00:00Z',
        issuedDate: '2026-11-10',
        issuedBy: 'Cashier',
        redemptions: [],
      },
      settings,
      makeLocations()[0]
    );
    expect(rvHtml).toContain('@page { size: 58mm auto;');
    expect(rvHtml).toContain('RV-MFS261110001');

    const stmtHtml = generatePartyBalancesStatementHtml({
      rows: [
        {
          id: 'p1',
          source: 'supplier',
          partyRoleLabel: 'Supplier / Mill',
          name: 'Apex Mills',
          companyOrSubtitle: 'Apex Textile Mills Ltd',
          category: 'Silk Weavers',
          phone: '077',
          city: 'Colombo',
          taxNumber: 'VAT-100',
          paymentTermsLabel: 'Net 30',
          totalBilledOrPurchased: 5000,
          totalPaidOrCollected: 0,
          amountToCollect: 0,
          amountToPay: 5000,
          netPosition: -5000,
          creditLimit: 50000,
          transactionCount: 1,
          lastActivityDate: '2026-11-10',
          status: 'to_pay',
        },
      ],
      totalToCollect: 0,
      totalToPay: 5000,
      netBalance: -5000,
      settings,
      filterSummary: 'All Vendors',
    });
    expect(stmtHtml).toContain('@page { size: A5 landscape;');
  });
});
