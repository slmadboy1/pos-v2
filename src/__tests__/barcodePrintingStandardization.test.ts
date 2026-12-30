import { describe, it, expect } from 'vitest';
import {
  BARCODE_LABEL_PRESETS,
  ZEBRA3_STANDARD_PAGE_WIDTH_MM,
  ZEBRA3_STANDARD_PAGE_HEIGHT_MM,
  encodeCode128B,
  encodePriceToCipher,
  generateBarcodeSvg,
  generateBarcodesHtml,
  generateZplScript,
  generateTsplScript,
  resolveEffectiveBarcodeOptions,
} from '../utils/printBarcodes';
import { INITIAL_LOCATIONS, INITIAL_STORE_SETTINGS } from '../data/initialData';
import { FabricItem, StoreSettings } from '../types';

const sampleFabric: FabricItem = {
  id: 'fab_std_1',
  code: 'SLK-500',
  barcode: '8901234567890',
  name: 'Banarasi Brocade Silk',
  category: 'Silk',
  weave: 'Brocade',
  color: 'Royal Gold',
  colorHex: '#d4af37',
  widthInches: 44,
  gsm: 190,
  rollId: 'R-42',
  batchNumber: 'B-2026-09',
  unit: 'meters',
  stockByLocation: { loc_main: 25 },
  costPrice: 1250,
  retailPrice: 2495,
  wholesalePrice: 1995,
  minWholesaleQty: 5,
  minStockAlert: 5,
  taxRatePercent: 5,
  hsnCode: '5007',
  featuredImage: '',
  description: 'Standardized barcode test item',
  addedDate: '2026-12-01',
};

describe('Barcode Printing Standardization', () => {
  it('encodes Code 128B with valid Start B (104), exact mod-103 checksum, Stop (106), and 10x quiet zones', () => {
    const encoded = encodeCode128B('SLK-500');
    expect(encoded.values[0]).toBe(104); // Start B
    expect(encoded.values[encoded.values.length - 1]).toBe(106); // Stop

    // Independently verify weighted mod-103 checksum
    let expectedSum = 104;
    for (let i = 0; i < 'SLK-500'.length; i++) {
      expectedSum += ('SLK-500'.charCodeAt(i) - 32) * (i + 1);
    }
    expect(encoded.checksum).toBe(expectedSum % 103);
    expect(encoded.values[encoded.values.length - 2]).toBe(expectedSum % 103);

    // Every data/control symbol is 11 modules; Stop is 13 modules; + 2 * 10 quiet zones
    const expectedModules = (encoded.values.length - 1) * 11 + 13 + 20;
    expect(encoded.totalModules).toBe(expectedModules);
  });

  it('renders crisp full-height ISO/IEC 15417 Code 128B bars with quiet zones and unstretched text', () => {
    const barsOnly = generateBarcodeSvg('8901234567890', 0, 40, false, 2);
    expect(barsOnly).toContain('shape-rendering="crispEdges"');
    expect(barsOnly).toContain('preserveAspectRatio="none"');
    expect(barsOnly).toContain('height:40px');
    expect(barsOnly).toContain('<rect x="20" y="0"'); // Left quiet zone: 10 * moduleScale(2) = 20
    expect(barsOnly).not.toContain('<text');

    const withText = generateBarcodeSvg('8901234567890', 0, 40, true, 2);
    expect(withText).toContain('shape-rendering="crispEdges"');
    expect(withText).toContain('8901234567890');
    expect(withText).not.toContain('<text'); // Rendered as crisp unstretched HTML below bars
  });

  it('keeps sheet_a4_24 strictly within A4 physical bounds (210mm x 297mm)', () => {
    const a4 = BARCODE_LABEL_PRESETS.sheet_a4_24;
    const cols = a4.sheetCols ?? 3;
    const rows = a4.sheetRows ?? 8;
    const marginX = a4.sheetMarginXMm ?? 0;
    const marginY = a4.sheetMarginYMm ?? 0;
    const totalW = marginX * 2 + cols * a4.widthMm + (cols - 1) * a4.colGapMm;
    const totalH = marginY * 2 + rows * a4.heightMm + (rows - 1) * a4.rowGapMm;

    expect(totalW).toBeLessThanOrEqual(210.01);
    expect(totalH).toBeLessThanOrEqual(297.01);
  });

  it('resolves consistent options across single-label, A4 sheet, and multi-column Zebra3 presets', () => {
    const zebra = resolveEffectiveBarcodeOptions(
      { preset: 'custom', styleName: 'Zebra3' },
      INITIAL_STORE_SETTINGS
    );
    expect(zebra.columnsCount).toBe(3);
    expect(zebra.pageWidthMm).toBe(ZEBRA3_STANDARD_PAGE_WIDTH_MM);
    expect(zebra.pageHeightMm).toBe(ZEBRA3_STANDARD_PAGE_HEIGHT_MM);
    expect(zebra.isMultiColumnRow).toBe(true);

    const single = resolveEffectiveBarcodeOptions(
      { preset: 'tag_50x25', columnsCount: 1, styleName: 'Standard' },
      INITIAL_STORE_SETTINGS
    );
    expect(single.pageWidthMm).toBe(50);
    expect(single.pageHeightMm).toBe(25);
    expect(single.singleLabelWidthMm).toBe(50);
  });

  it('generates HTML honoring columnsCount (2-across), borderStyle=none, and exact @page size', () => {
    const html2Col = generateBarcodesHtml(
      [{ fabric: sampleFabric, quantity: 3 }],
      {
        preset: 'custom',
        styleName: 'Standard',
        columnsCount: 2,
        pageWidthMm: 102,
        pageHeightMm: 25,
        horizontalGapMm: 2,
        borderStyle: 'none',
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

    expect(html2Col).toContain('size: 102mm 25mm;');
    expect(html2Col).toContain('margin: 0mm;');
    // 3 labels across 2 columns = 2 rows (first row has 2 labels, second has 1)
    const rowMatches = html2Col.match(/class="zebra3-page-row"/g) || [];
    expect(rowMatches.length).toBe(2);
    expect(html2Col).toContain('calc((100% - 2mm) / 2)');
    expect(html2Col).toContain('border: none;');
    expect(html2Col).not.toContain('border: 0.5px solid #888;');
  });

  it('scales ZPL and TSPL dimensions accurately for 203 DPI and 300 DPI custom presets', () => {
    const settings300: StoreSettings = {
      ...INITIAL_STORE_SETTINGS,
      industrialBarcodeSettings: {
        ...(INITIAL_STORE_SETTINGS.industrialBarcodeSettings as any),
        printerDpi: 300,
        darknessBurn: 12,
        printSpeedIps: 4,
        labelPreset: 'swatch_60x40',
        columnsCount: 1,
        horizontalGapMm: 2,
        verticalGapMm: 2,
        barcodeHeightMm: 12,
        barcodeLineWidth: 'medium',
        showHumanReadableText: true,
        humanTextPosition: 'below',
        defaultShowStoreName: true,
        defaultShowItemName: true,
        defaultShowRetailPrice: true,
        defaultShowPriceCipher: false,
        defaultShowRollBatch: true,
        defaultShowWidth: true,
        defaultShowColor: false,
        defaultShowCategory: false,
        defaultShowHsnCode: false,
        defaultShowItemCode: true,
        borderStyle: 'none',
        sensorType: 'gap_notch',
        printerProtocol: 'zpl',
        symbology: 'code128',
        customWidthMm: 60,
        customHeightMm: 40,
      },
    };

    const opts = resolveEffectiveBarcodeOptions(
      { preset: 'swatch_60x40', columnsCount: 1 },
      settings300
    );

    const zpl = generateZplScript([{ fabric: sampleFabric, quantity: 1 }], settings300, opts);
    // 60mm @ 300 DPI = round(60 * 300 / 25.4) = 709 dots
    // 40mm @ 300 DPI = round(40 * 300 / 25.4) = 472 dots
    expect(zpl).toContain('^PW709');
    expect(zpl).toContain('^LL472');
    expect(zpl).toContain('^MD12');
    expect(zpl).toContain('^PR4');
    expect(zpl).toContain('8901234567890');

    const tspl = generateTsplScript([{ fabric: sampleFabric, quantity: 1 }], settings300, opts);
    expect(tspl).toContain('SIZE 60 mm, 40 mm');
    expect(tspl).toContain('DENSITY 12');
    expect(tspl).toContain('SPEED 4');
    expect(tspl).toContain('"128"');
  });

  it('preserves existing price cipher encoding behavior', () => {
    const cipher = encodePriceToCipher(1250, {
      enabled: true,
      targetPrice: 'cost_price',
      presetWord: 'CYBERLANDX',
      digit0: 'X',
      digit1: 'C',
      digit2: 'Y',
      digit3: 'B',
      digit4: 'E',
      digit5: 'R',
      digit6: 'L',
      digit7: 'A',
      digit8: 'N',
      digit9: 'D',
      repeatChar1: 'P',
      repeatChar2: 'J',
      repeatChar3: 'Z',
      repeatHandling: true,
      repeatRule: 'all_occurrences',
      rounding: 'round_whole',
      includeDecimal: false,
      displayFormat: 'cipher_only',
    } as any);
    expect(cipher).toBe('CYRX');
  });
});
