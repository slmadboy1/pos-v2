import { describe, it, expect } from 'vitest';
import {
  getEssentialCsvColumnKeys,
  getLocationReceiptShortCode,
  getProductCsvColumnSpecs,
  getTransferCsvColumnSpecs,
  groupUploadedCsvHeaders,
  generateProductsCsvTemplate,
  generateProductsCsvExport,
  generateTransfersCsvTemplate,
  parseCsvText,
} from '../utils/csvHelpers';
import {
  getFabricPriceSummary,
  getVariantTotalStock,
  groupItemsBySharedBarcode,
} from '../utils/productInventoryUtils';
import { INITIAL_LOCATIONS, INITIAL_SUPPLIERS, INITIAL_FABRICS } from '../data/initialData';
import { FabricItem, Location } from '../types';

describe('Bulk CSV Schema, Guide Parity & Receipt Short-Code Location Headers', () => {
  it('derives Stock_<ShortCode> headers strictly from configured Branch Code (ignoring stale branchInvoicePrefix)', () => {
    const customLocations: Location[] = [
      {
        id: 'loc_1',
        name: 'Kandy Flagship',
        code: 'KND-01',
        type: 'showroom',
        address: '',
        phone: '',
        taxNumber: '',
        branchSettings: { useCustomReceiptProfile: true, branchInvoicePrefix: 'KKY-INV-' },
      },
      {
        id: 'loc_2',
        name: 'Galle Fort Boutique',
        code: 'GAL-02',
        type: 'boutique',
        address: '',
        phone: '',
        taxNumber: '',
        branchSettings: { useCustomReceiptProfile: false, branchInvoicePrefix: 'KKY-INV-' },
      },
    ];

    expect(getLocationReceiptShortCode(customLocations[0], customLocations)).toBe('KND');
    expect(getLocationReceiptShortCode(customLocations[1], customLocations)).toBe('GAL');

    const specs = getProductCsvColumnSpecs(customLocations);
    const dynamicLocKeys = specs.filter((s) => s.isDynamicLocation).map((s) => s.key);
    expect(dynamicLocKeys).toEqual(['Stock_KND', 'Stock_GAL']);
  });

  it('disambiguates colliding branch prefixes cleanly', () => {
    const dupLocations: Location[] = [
      { id: 'l1', name: 'Branch 1', code: 'LOC-1', type: 'showroom', address: '', phone: '', taxNumber: '' },
      { id: 'l2', name: 'Branch 2', code: 'LOC-2', type: 'showroom', address: '', phone: '', taxNumber: '' },
    ];

    expect(getLocationReceiptShortCode(dupLocations[0], dupLocations)).toBe('LOC1');
    expect(getLocationReceiptShortCode(dupLocations[1], dupLocations)).toBe('LOC2');
  });

  it('maintains 100% 1-to-1 header parity between guide specs, product template, and product export', () => {
    const specs = getProductCsvColumnSpecs(INITIAL_LOCATIONS);
    const templateCsv = generateProductsCsvTemplate(INITIAL_LOCATIONS, INITIAL_SUPPLIERS);
    const parsedTemplate = parseCsvText(templateCsv);

    expect(parsedTemplate.headers).toEqual(specs.map((s) => s.key));
    expect(parsedTemplate.headers.length).toBe(specs.length);

    // Must include previously missing textile & quantity columns
    expect(parsedTemplate.headers).toContain('Quantity');
    expect(parsedTemplate.headers).toContain('Unit');
    expect(parsedTemplate.headers).toContain('RollId');
    expect(parsedTemplate.headers).toContain('BatchNumber');
    expect(parsedTemplate.headers).toContain('DyeLotNumber');
    expect(parsedTemplate.headers).toContain('MinWholesaleQty');
    expect(parsedTemplate.headers).toContain('MinStockAlert');
    expect(parsedTemplate.headers).toContain('Notes');
    expect(parsedTemplate.headers).toContain('MfdDate');
    expect(parsedTemplate.headers).toContain('ExpiryDate');
    expect(parsedTemplate.headers).toContain('SameBarcodeMultiPrice');
    expect(parsedTemplate.headers).toContain('BarcodePriceVariants');

    // Dynamic receipt short-code headers for INITIAL_LOCATIONS (MFS, CLW, MSB, WMO)
    expect(parsedTemplate.headers).toContain('Stock_MFS');
    expect(parsedTemplate.headers).toContain('Stock_CLW');
    expect(parsedTemplate.headers).toContain('Stock_MSB');
    expect(parsedTemplate.headers).toContain('Stock_WMO');

    // Headers-only template must contain 0 hardcoded sample rows
    expect(parsedTemplate.rows.length).toBe(0);

    // Verify catalog export uses the exact same header columns and preserves MFD/EXP dates
    const exportCsv = generateProductsCsvExport(
      [
        {
          id: 'fab_exp_1',
          code: 'DP-101',
          barcode: '8901111222233',
          name: 'Soft Diapers Pack M',
          category: 'Baby Care',
          weave: 'Packaged',
          color: 'White',
          colorHex: '#ffffff',
          widthInches: 0,
          gsm: 0,
          rollId: '',
          batchNumber: 'B-01',
          unit: 'pieces',
          stockByLocation: {},
          costPrice: 1200,
          retailPrice: 1650,
          wholesalePrice: 1450,
          minWholesaleQty: 5,
          minStockAlert: 3,
          taxRatePercent: 5,
          hsnCode: '9619',
          featuredImage: '',
          description: 'Packaged retail item',
          addedDate: '2026-01-15',
          mfdDate: '2026-01-15',
          expiryDate: '2027-01-15',
        },
      ],
      INITIAL_LOCATIONS,
      INITIAL_SUPPLIERS
    );
    const parsedExport = parseCsvText(exportCsv);
    expect(parsedExport.headers).toEqual(specs.map((s) => s.key));
    expect(parsedExport.rows[0].MfdDate).toBe('2026-01-15');
    expect(parsedExport.rows[0].ExpiryDate).toBe('2027-01-15');
  });

  it('maintains 1-to-1 parity for transfer CSV template and specs with receipt short codes', () => {
    const specs = getTransferCsvColumnSpecs(INITIAL_LOCATIONS);
    const csv = generateTransfersCsvTemplate(INITIAL_LOCATIONS, INITIAL_FABRICS);
    const parsed = parseCsvText(csv);

    expect(parsed.headers).toEqual(specs.map((s) => s.key));
    expect(parsed.rows.length).toBe(0);
  });

  it('builds Essentials-only required headers across all system branches and smart-groups uploaded headers', () => {
    const essentialKeys = getEssentialCsvColumnKeys(INITIAL_LOCATIONS);
    expect(essentialKeys).toEqual([
      'Name',
      'Barcode',
      'Stock_MFS',
      'Stock_CLW',
      'Stock_MSB',
      'Stock_WMO',
      'CostPrice',
      'RetailPrice',
      'SourceType',
      'PaymentStatus',
    ]);

    const grouped = groupUploadedCsvHeaders(
      ['Name', 'Barcode', 'Color', 'Size', 'Stock_MFS', 'Stock_CLW', 'CostPrice', 'RetailPrice', 'SourceType', 'PaymentStatus'],
      INITIAL_LOCATIONS
    );

    const byId = Object.fromEntries(grouped.map((g) => [g.id, g.headers]));
    expect(byId.identity).toEqual(['Name', 'Barcode']);
    expect(byId.variants_specs).toEqual(['Color', 'Size']);
    expect(byId.branch_stock).toEqual(['Stock_MFS', 'Stock_CLW']);
    expect(byId.pricing).toEqual(['CostPrice', 'RetailPrice']);
    expect(byId.sourcing_payment).toEqual(['SourceType', 'PaymentStatus']);
  });

  it('groups shared-barcode items for storefront sliding cards, inventory view, and variant price summaries', () => {
    const items = [
      { id: '1', barcode: '8901234567890', name: 'Silk Crimson' },
      { id: '2', barcode: '8909999999999', name: 'Cotton Ivory' },
      { id: '3', barcode: '8901234567890', name: 'Silk Emerald' },
    ];
    const groups = groupItemsBySharedBarcode(items);
    expect(groups.length).toBe(2);
    expect(groups[0].isSharedGroup).toBe(true);
    expect(groups[0].items.map((i) => i.id)).toEqual(['1', '3']);
    expect(groups[1].isSharedGroup).toBe(false);
    expect(groups[1].items.map((i) => i.id)).toEqual(['2']);

    const sampleFabric: FabricItem = {
      id: 'fab_v1',
      code: 'F-V1',
      barcode: '8901234567890',
      name: 'Silk Kurti',
      category: 'Silk',
      weave: 'Plain',
      color: 'Crimson',
      colorHex: '#991B1B',
      widthInches: 0,
      gsm: 140,
      rollId: 'ROL-1',
      batchNumber: 'BT-1',
      unit: 'pieces',
      stockByLocation: { loc_main: 12, loc_warehouse: 8 },
      costPrice: 500,
      retailPrice: 1200,
      wholesalePrice: 900,
      minWholesaleQty: 5,
      minStockAlert: 3,
      taxRatePercent: 5,
      hsnCode: '6206',
      featuredImage: '',
      description: '',
      addedDate: '2026-04-01',
      variants: [
        {
          id: 'v1',
          color: 'Crimson',
          colorHex: '#991B1B',
          size: 'M',
          retailPrice: 1200,
          costPrice: 500,
          wholesalePrice: 900,
          stockByLocation: { loc_main: 7, loc_warehouse: 5 },
          priceOptions: [{ id: 'po1', label: 'Export Grade', retailPrice: 1550 }],
        },
        {
          id: 'v2',
          color: 'Emerald',
          colorHex: '#047857',
          size: 'L',
          retailPrice: 1300,
          stockByLocation: { loc_main: 5, loc_warehouse: 3 },
        },
      ],
    };

    expect(getVariantTotalStock(sampleFabric.variants![0], INITIAL_LOCATIONS)).toBe(12);
    const summary = getFabricPriceSummary(sampleFabric);
    expect(summary.minRetail).toBe(1200);
    expect(summary.maxRetail).toBe(1550);
    expect(summary.hasMultiplePrices).toBe(true);
    expect(summary.totalVariantCount).toBe(2);
    expect(summary.priceOptionCount).toBe(1);
  });
});
