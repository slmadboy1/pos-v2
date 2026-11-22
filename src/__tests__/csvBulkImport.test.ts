import { describe, it, expect } from 'vitest';
import {
  getLocationReceiptShortCode,
  getProductCsvColumnSpecs,
  getTransferCsvColumnSpecs,
  generateProductsCsvTemplate,
  generateProductsCsvExport,
  generateTransfersCsvTemplate,
  parseCsvText,
} from '../utils/csvHelpers';
import { INITIAL_LOCATIONS, INITIAL_SUPPLIERS, INITIAL_FABRICS } from '../data/initialData';
import { Location } from '../types';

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

    // Verify all sample rows parse cleanly without shifted columns
    expect(parsedTemplate.rows.length).toBe(3);
    expect(parsedTemplate.rows[0].Quantity).toBe('45.0');
    expect(parsedTemplate.rows[0].Stock_MFS).toBe('45.0');
    expect(parsedTemplate.rows[0].Unit).toBe('yards');
    expect(parsedTemplate.rows[0].RollId).toBe('ROL-90481');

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
    expect(parsed.rows[0].FromLocation).toBe('MSB');
    expect(parsed.rows[0].ToLocation).toBe('MFS');
  });
});
