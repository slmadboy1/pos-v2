import { FabricItem, StoreSettings, Location, BarcodeCipherSettings, IndustrialBarcodeSettings } from '../types';
import { printHtmlDocument } from './printReceipt';
import { getCurrencySymbol } from './currencyUtils';

export type BarcodeLabelPreset =
  | 'tag_50x25'
  | 'swatch_60x40'
  | 'bale_100x60'
  | 'tag_38x25'
  | 'tag_50x35'
  | 'sheet_a4_24'
  | 'custom';

export interface BarcodePrintItem {
  fabric: FabricItem;
  quantity: number;
  customNotes?: string;
}

export interface BarcodePrintOptions {
  preset: BarcodeLabelPreset;
  showPrice: boolean;
  showWidth: boolean;
  showColor: boolean;
  showCategory: boolean;
  showRollBatch: boolean;
  showHsnCode: boolean;
  showStoreName: boolean;
  showBarcodeNumber: boolean;
  showPriceCipher?: boolean;
  showMfdExp?: boolean;
  customWidthMm?: number;
  customHeightMm?: number;
  columnsCount?: 1 | 2 | 3;
  borderStyle?: 'none' | 'solid_hairline' | 'dashed';
  horizontalGapMm?: number;
  verticalGapMm?: number;
  barcodeLineWidth?: 'thin' | 'medium' | 'thick';

  // Live Pre-Print Adjuster Attributes
  pageWidthMm?: number; // e.g. 112
  pageHeightMm?: number; // e.g. 24.5
  priceFontSize?: number; // e.g. 4
  barcodeHeight?: number; // e.g. 8
  codeFontSize?: number; // e.g. 3.2
  nameFontSize?: number; // e.g. 2.5
  pcodeFontSize?: number; // e.g. 3
  bnameFontSize?: number; // e.g. 1.8
  paddingMm?: number; // e.g. 2
  styleName?: string; // e.g. 'Zebra3' | 'Zebra2' | 'Zebra1' | 'Standard'
  organizationName?: string;
  enableOrganizationName?: boolean;
  enablePriceCode?: boolean;
  enableProductName?: boolean;
  enableSerialNumber?: boolean;
  // Element Layout Placement (What thing goes on which side)
  orgNamePosition?: 'left_vertical' | 'top_header' | 'right_vertical' | 'bottom' | 'hidden';
  pricePosition?: 'top_large' | 'bottom_row' | 'right_vertical' | 'hidden';
  cipherPosition?: 'right_vertical' | 'left_vertical' | 'beside_code' | 'bottom' | 'top_badge' | 'hidden';
  namePosition?: 'bottom' | 'top' | 'hidden';
  barcodeNumberPosition?: 'below' | 'above' | 'hidden';
}

// ----------------------------------------------------------------------
// Cost Code / Secret Price Cipher Engine (Unique letters for 0-9 & repeats)
// ----------------------------------------------------------------------
export interface CipherPresetDefinition {
  id: string;
  name: string;
  word: string;
  description: string;
  digits: Record<string, string>;
  repeat1?: string;
  repeat2?: string;
  emptyLetter?: string;
}

export const CIPHER_PRESET_DEFINITIONS: CipherPresetDefinition[] = [
  {
    id: 'CYBERLANDX',
    name: "CYBERLANDX (Enterprise System Default)",
    word: 'CYBERLANDX',
    description: 'C=1, Y=2, B=3, E=4, R=5, L=6, A=7, N=8, D=9, X=0 (Repeats: 2nd=P, 3rd=J, Empty=S)',
    digits: { '1': 'C', '2': 'Y', '3': 'B', '4': 'E', '5': 'R', '6': 'L', '7': 'A', '8': 'N', '9': 'D', '0': 'X' },
    repeat1: 'P',
    repeat2: 'J',
    emptyLetter: 'S',
  },
  {
    id: 'BLACKSMITH',
    name: 'BLACKSMITH (Standard Retail)',
    word: 'BLACKSMITH',
    description: 'B=1, L=2, A=3, C=4, K=5, S=6, M=7, I=8, T=9, H=0',
    digits: { '1': 'B', '2': 'L', '3': 'A', '4': 'C', '5': 'K', '6': 'S', '7': 'M', '8': 'I', '9': 'T', '0': 'H' },
    repeat1: 'X',
    repeat2: 'Y',
  },
  {
    id: 'GODHELPUSX',
    name: 'GODHELPUSX (Classic Textile)',
    word: 'GODHELPUSX',
    description: 'G=1, O=2, D=3, H=4, E=5, L=6, P=7, U=8, S=9, X=0',
    digits: { '1': 'G', '2': 'O', '3': 'D', '4': 'H', '5': 'E', '6': 'L', '7': 'P', '8': 'U', '9': 'S', '0': 'X' },
    repeat1: 'X',
    repeat2: 'Y',
  },
  {
    id: 'MONEYTALKS',
    name: 'MONEYTALKS (Wholesale)',
    word: 'MONEYTALKS',
    description: 'M=1, O=2, N=3, E=4, Y=5, T=6, A=7, L=8, K=9, S=0',
    digits: { '1': 'M', '2': 'O', '3': 'N', '4': 'E', '5': 'Y', '6': 'T', '7': 'A', '8': 'L', '9': 'K', '0': 'S' },
    repeat1: 'X',
    repeat2: 'Y',
  },
  {
    id: 'PRAYTOJESU',
    name: 'PRAYTOJESU (Apparel Merchant)',
    word: 'PRAYTOJESU',
    description: 'P=1, R=2, A=3, Y=4, T=5, O=6, J=7, E=8, S=9, U=0',
    digits: { '1': 'P', '2': 'R', '3': 'A', '4': 'Y', '5': 'T', '6': 'O', '7': 'J', '8': 'E', '9': 'S', '0': 'U' },
    repeat1: 'X',
    repeat2: 'Y',
  },
  {
    id: 'CASHPROFIT',
    name: 'CASHPROFIT (Garment Export)',
    word: 'CASHPROFIT',
    description: 'C=1, A=2, S=3, H=4, P=5, R=6, O=7, F=8, I=9, T=0',
    digits: { '1': 'C', '2': 'A', '3': 'S', '4': 'H', '5': 'P', '6': 'R', '7': 'O', '8': 'F', '9': 'I', '0': 'T' },
    repeat1: 'X',
    repeat2: 'Y',
  },
];

/**
 * Encodes numeric price into an industrial secret textile price code.
 * Replaces digits 0-9 with unique letters, and applies special substitution
 * characters (repeatChar1, repeatChar2, repeatChar3) for duplicate/repeating digits.
 */
export function encodePriceToCipher(
  price: number,
  config?: BarcodeCipherSettings
): string {
  if (!config || config.enabled === false || config.enablePriceCode === false) return '';

  const digitMap: Record<string, string> = {
    '0': (config.digit0 || 'X').toUpperCase().trim() || 'X',
    '1': (config.digit1 || 'C').toUpperCase().trim() || 'C',
    '2': (config.digit2 || 'Y').toUpperCase().trim() || 'Y',
    '3': (config.digit3 || 'B').toUpperCase().trim() || 'B',
    '4': (config.digit4 || 'E').toUpperCase().trim() || 'E',
    '5': (config.digit5 || 'R').toUpperCase().trim() || 'R',
    '6': (config.digit6 || 'L').toUpperCase().trim() || 'L',
    '7': (config.digit7 || 'A').toUpperCase().trim() || 'A',
    '8': (config.digit8 || 'N').toUpperCase().trim() || 'N',
    '9': (config.digit9 || 'D').toUpperCase().trim() || 'D',
  };

  const repHandling = config.repeatHandling !== false;
  const rep1 = (config.repeatChar1 || 'P').toUpperCase().trim() || 'P';
  const rep2 = (config.repeatChar2 || 'J').toUpperCase().trim() || 'J';
  const rep3 = (config.repeatChar3 || 'Z').toUpperCase().trim() || 'Z';
  const loopPattern = config.repeatLoopingPattern || 'loop_2nd_3rd';
  const emptyLetter = (config.emptyPlaceLetter || 'S').toUpperCase().trim() || 'S';

  // Format numeric string
  let numStr = '';
  if (config.rounding === 'round_whole' || !config.includeDecimal) {
    numStr = Math.round(price).toString();
  } else {
    numStr = (Math.round(price * 100) / 100).toString();
  }

  let encoded = '';
  let prevDigit: string | null = null;
  const countMap: Record<string, number> = {};

  for (let i = 0; i < numStr.length; i++) {
    const ch = numStr[i];
    if (ch === '.') {
      encoded += '.';
      prevDigit = null;
      continue;
    }

    if (ch >= '0' && ch <= '9') {
      const isConsecutive = ch === prevDigit;
      const seenCount = countMap[ch] || 0;
      const isDuplicate = repHandling && (config.repeatRule === 'consecutive_only' ? isConsecutive : seenCount > 0);

      if (isDuplicate) {
        // Repeat handling enabled
        let repChar = rep1;
        if (seenCount === 1) {
          // 1st duplicate (2nd instance, e.g. 55)
          repChar = rep1;
        } else if (seenCount === 2) {
          // 2nd duplicate (3rd instance, e.g. 555)
          repChar = rep2;
        } else {
          // Further repeats (4th, 5th, etc. instance, e.g. 5555)
          if (loopPattern === 'loop_2nd_3rd') {
            repChar = seenCount % 2 === 1 ? rep1 : rep2;
          } else if (loopPattern === 'hold_3rd') {
            repChar = rep2;
          } else if (loopPattern === 'empty_letter') {
            repChar = emptyLetter;
          } else {
            repChar = digitMap[ch] || ch;
          }
        }

        encoded += repChar;
        countMap[ch] = seenCount + 1;
      } else {
        encoded += digitMap[ch] || ch;
        countMap[ch] = 1;
      }
      prevDigit = ch;
    } else {
      encoded += ch;
      prevDigit = null;
    }
  }

  const prefix = config.prefix || '';
  const suffix = config.suffix || '';
  const body = `${prefix}${encoded}${suffix}`;

  switch (config.displayFormat) {
    case 'cp_label':
      return `CP: ${body}`;
    case 'secret_tag':
      return `*${body}*`;
    case 'code_label':
    case 'cipher_only':
    default:
      return body;
  }
}

/**
 * Step-by-step breakdown explanation for simulator in settings UI
 */
export function explainCipherEncoding(
  price: number,
  config?: BarcodeCipherSettings
): {
  finalCipher: string;
  steps: Array<{
    digit: string;
    outputChar: string;
    rule: 'direct_map' | 'repeat_1' | 'repeat_2' | 'repeat_3' | 'decimal';
    note: string;
  }>;
} {
  const finalCipher = encodePriceToCipher(price, config);
  if (!config) {
    return { finalCipher, steps: [] };
  }

  const digitMap: Record<string, string> = {
    '0': (config.digit0 || 'H').toUpperCase().trim() || 'H',
    '1': (config.digit1 || 'B').toUpperCase().trim() || 'B',
    '2': (config.digit2 || 'L').toUpperCase().trim() || 'L',
    '3': (config.digit3 || 'A').toUpperCase().trim() || 'A',
    '4': (config.digit4 || 'C').toUpperCase().trim() || 'C',
    '5': (config.digit5 || 'K').toUpperCase().trim() || 'K',
    '6': (config.digit6 || 'S').toUpperCase().trim() || 'S',
    '7': (config.digit7 || 'M').toUpperCase().trim() || 'M',
    '8': (config.digit8 || 'I').toUpperCase().trim() || 'I',
    '9': (config.digit9 || 'T').toUpperCase().trim() || 'T',
  };

  const rep1 = (config.repeatChar1 || 'X').toUpperCase().trim() || 'X';
  const rep2 = (config.repeatChar2 || 'Y').toUpperCase().trim() || 'Y';
  const rep3 = (config.repeatChar3 || 'Z').toUpperCase().trim() || 'Z';

  let numStr = '';
  if (config.rounding === 'round_whole' || !config.includeDecimal) {
    numStr = Math.round(price).toString();
  } else {
    numStr = (Math.round(price * 100) / 100).toString();
  }

  const steps: Array<{
    digit: string;
    outputChar: string;
    rule: 'direct_map' | 'repeat_1' | 'repeat_2' | 'repeat_3' | 'decimal';
    note: string;
  }> = [];

  let prevDigit: string | null = null;
  const countMap: Record<string, number> = {};

  for (let i = 0; i < numStr.length; i++) {
    const ch = numStr[i];
    if (ch === '.') {
      steps.push({ digit: '.', outputChar: '.', rule: 'decimal', note: 'Decimal point preserved' });
      prevDigit = null;
      continue;
    }

    if (ch >= '0' && ch <= '9') {
      const isConsecutive = ch === prevDigit;
      const seenCount = countMap[ch] || 0;
      const isDuplicate = config.repeatRule === 'consecutive_only' ? isConsecutive : seenCount > 0;

      if (isDuplicate) {
        const repeatStage = seenCount;
        let repChar = rep1;
        let rule: 'repeat_1' | 'repeat_2' | 'repeat_3' = 'repeat_1';
        let desc = `1st repeat substitution of digit '${ch}'`;

        if (repeatStage === 2) {
          repChar = rep2;
          rule = 'repeat_2';
          desc = `2nd repeat substitution of digit '${ch}'`;
        } else if (repeatStage >= 3) {
          repChar = rep3;
          rule = 'repeat_3';
          desc = `3rd repeat substitution of digit '${ch}'`;
        }

        steps.push({ digit: ch, outputChar: repChar, rule, note: desc });
        countMap[ch] = seenCount + 1;
      } else {
        const out = digitMap[ch] || ch;
        steps.push({ digit: ch, outputChar: out, rule: 'direct_map', note: `Key mapping for digit '${ch}'` });
        countMap[ch] = 1;
      }
      prevDigit = ch;
    }
  }

  return { finalCipher, steps };
}

// ----------------------------------------------------------------------
// Canonical Barcode Label Presets & Physical Dimensions Registry
// ----------------------------------------------------------------------
export interface BarcodeLabelPresetSpec {
  id: BarcodeLabelPreset;
  label: string;
  shortLabel: string;
  description: string;
  widthMm: number;
  heightMm: number;
  pageWidthMm: number;
  pageHeightMm: number;
  columns: 1 | 2 | 3;
  colGapMm: number;
  rowGapMm: number;
  paddingMm: number;
  barcodeHeightMm: number;
  fontSizePx: number;
  isSheet: boolean;
  sheetCols?: number;
  sheetRows?: number;
  sheetMarginXMm?: number;
  sheetMarginYMm?: number;
}

export const BARCODE_LABEL_PRESETS: Record<BarcodeLabelPreset, BarcodeLabelPresetSpec> = {
  tag_50x25: {
    id: 'tag_50x25',
    label: '50mm × 25mm',
    shortLabel: '50×25',
    description: 'Standard Roll / Bolt Tag',
    widthMm: 50,
    heightMm: 25,
    pageWidthMm: 50,
    pageHeightMm: 25,
    columns: 1,
    colGapMm: 0,
    rowGapMm: 2,
    paddingMm: 2,
    barcodeHeightMm: 8.5,
    fontSizePx: 8.5,
    isSheet: false,
  },
  tag_38x25: {
    id: 'tag_38x25',
    label: '38mm × 25mm',
    shortLabel: '38×25',
    description: 'Compact 1.5" Shelf Tag',
    widthMm: 38,
    heightMm: 25,
    pageWidthMm: 38,
    pageHeightMm: 25,
    columns: 1,
    colGapMm: 0,
    rowGapMm: 2,
    paddingMm: 1.5,
    barcodeHeightMm: 7.5,
    fontSizePx: 7.5,
    isSheet: false,
  },
  tag_50x35: {
    id: 'tag_50x35',
    label: '50mm × 35mm',
    shortLabel: '50×35',
    description: 'Dual Wholesale Label',
    widthMm: 50,
    heightMm: 35,
    pageWidthMm: 50,
    pageHeightMm: 35,
    columns: 1,
    colGapMm: 0,
    rowGapMm: 2,
    paddingMm: 2,
    barcodeHeightMm: 11,
    fontSizePx: 9,
    isSheet: false,
  },
  swatch_60x40: {
    id: 'swatch_60x40',
    label: '60mm × 40mm',
    shortLabel: '60×40',
    description: 'Fabric Swatch Tag',
    widthMm: 60,
    heightMm: 40,
    pageWidthMm: 60,
    pageHeightMm: 40,
    columns: 1,
    colGapMm: 0,
    rowGapMm: 2,
    paddingMm: 2.5,
    barcodeHeightMm: 12,
    fontSizePx: 10,
    isSheet: false,
  },
  bale_100x60: {
    id: 'bale_100x60',
    label: '100mm × 60mm',
    shortLabel: '100×60',
    description: 'Master Carton / Bale',
    widthMm: 100,
    heightMm: 60,
    pageWidthMm: 100,
    pageHeightMm: 60,
    columns: 1,
    colGapMm: 0,
    rowGapMm: 2,
    paddingMm: 4,
    barcodeHeightMm: 18,
    fontSizePx: 12,
    isSheet: false,
  },
  sheet_a4_24: {
    id: 'sheet_a4_24',
    label: 'A4 Sticker Sheet',
    shortLabel: 'A4-24',
    description: '24 Stickers (3×8 Grid, 64×33.9mm)',
    // 3 * 64mm + 2 * 2mm = 196mm (fits inside 210mm A4 with 7mm left/right margin)
    // 8 * 33.9mm + 7 * 0mm = 271.2mm (fits inside 297mm A4 with 12.9mm top/bottom margin)
    widthMm: 64,
    heightMm: 33.9,
    pageWidthMm: 210,
    pageHeightMm: 297,
    columns: 3,
    colGapMm: 2,
    rowGapMm: 0,
    paddingMm: 2,
    barcodeHeightMm: 10.5,
    fontSizePx: 9,
    isSheet: true,
    sheetCols: 3,
    sheetRows: 8,
    sheetMarginXMm: 7,
    sheetMarginYMm: 12.9,
  },
  custom: {
    id: 'custom',
    label: 'Custom Size',
    shortLabel: 'Custom',
    description: 'User-defined Thermal Pitch',
    widthMm: 50,
    heightMm: 25,
    pageWidthMm: 50,
    pageHeightMm: 25,
    columns: 1,
    colGapMm: 2,
    rowGapMm: 2,
    paddingMm: 2,
    barcodeHeightMm: 8,
    fontSizePx: 9,
    isSheet: false,
  },
};

export const ZEBRA3_STANDARD_PAGE_WIDTH_MM = 112;
export const ZEBRA3_STANDARD_PAGE_HEIGHT_MM = 24.5;
export const MAX_BARCODE_COPIES_PER_ITEM = 500;

export interface ResolvedBarcodeOptions extends Required<Pick<
  BarcodePrintOptions,
  | 'preset'
  | 'showPrice'
  | 'showWidth'
  | 'showColor'
  | 'showCategory'
  | 'showRollBatch'
  | 'showHsnCode'
  | 'showStoreName'
  | 'showBarcodeNumber'
  | 'showPriceCipher'
  | 'showMfdExp'
  | 'columnsCount'
  | 'borderStyle'
  | 'horizontalGapMm'
  | 'verticalGapMm'
  | 'barcodeLineWidth'
  | 'pageWidthMm'
  | 'pageHeightMm'
  | 'priceFontSize'
  | 'barcodeHeight'
  | 'codeFontSize'
  | 'nameFontSize'
  | 'pcodeFontSize'
  | 'bnameFontSize'
  | 'paddingMm'
  | 'styleName'
  | 'organizationName'
  | 'enableOrganizationName'
  | 'enablePriceCode'
  | 'enableProductName'
  | 'enableSerialNumber'
  | 'orgNamePosition'
  | 'pricePosition'
  | 'cipherPosition'
  | 'namePosition'
  | 'barcodeNumberPosition'
>> {
  singleLabelWidthMm: number;
  singleLabelHeightMm: number;
  isSheet: boolean;
  isMultiColumnRow: boolean;
  printerDpi: 203 | 300 | 600;
  darknessBurn: number;
  printSpeedIps: number;
  fontSizePx: number;
  sheetMarginXMm: number;
  sheetMarginYMm: number;
}

function clampNum(value: number | undefined, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function clampColumns(value: number | undefined, fallback: 1 | 2 | 3): 1 | 2 | 3 {
  if (value === 3) return 3;
  if (value === 2) return 2;
  if (value === 1) return 1;
  return fallback;
}

/**
 * Single canonical option resolver shared by HTML printing, live previews, ZPL, and TSPL.
 * Ensures BarcodePrinterManager, PrePrintAdjusterModal, and BarcodeSettingsTab produce identical output.
 */
export function resolveEffectiveBarcodeOptions(
  options: Partial<BarcodePrintOptions> = {},
  settings?: StoreSettings
): ResolvedBarcodeOptions {
  const industrial: Partial<IndustrialBarcodeSettings> = settings?.industrialBarcodeSettings || {};
  const cipher = settings?.barcodeCipher;

  const preset: BarcodeLabelPreset =
    options.preset && BARCODE_LABEL_PRESETS[options.preset]
      ? options.preset
      : industrial.labelPreset && BARCODE_LABEL_PRESETS[industrial.labelPreset]
      ? industrial.labelPreset
      : 'tag_50x25';

  const spec = BARCODE_LABEL_PRESETS[preset];
  const isSheet = spec.isSheet;
  const styleName = options.styleName ?? industrial.printStyleName ?? (isSheet ? 'Standard' : 'Standard');
  const isZebra3Style = styleName === 'Zebra3';

  const rawCols = isSheet
    ? spec.columns
    : options.columnsCount ?? (isZebra3Style ? 3 : industrial.columnsCount ?? spec.columns);
  const columnsCount = clampColumns(rawCols, isZebra3Style ? 3 : spec.columns);

  const horizontalGapMm = isSheet
    ? spec.colGapMm
    : clampNum(options.horizontalGapMm ?? industrial.horizontalGapMm, columnsCount > 1 ? 2 : 0, 0, 15);
  const verticalGapMm = isSheet
    ? spec.rowGapMm
    : clampNum(options.verticalGapMm ?? industrial.verticalGapMm, 2, 0, 15);

  let pageWidthMm: number;
  let pageHeightMm: number;
  let singleLabelWidthMm: number;
  let singleLabelHeightMm: number;

  if (isSheet) {
    pageWidthMm = spec.pageWidthMm;
    pageHeightMm = spec.pageHeightMm;
    singleLabelWidthMm = spec.widthMm;
    singleLabelHeightMm = spec.heightMm;
  } else if (isZebra3Style && preset !== 'bale_100x60' && preset !== 'swatch_60x40' && preset !== 'tag_50x35') {
    const defaultW = columnsCount === 3 ? ZEBRA3_STANDARD_PAGE_WIDTH_MM : spec.pageWidthMm;
    const defaultH = columnsCount === 3 ? ZEBRA3_STANDARD_PAGE_HEIGHT_MM : spec.pageHeightMm;
    pageWidthMm = clampNum(
      options.pageWidthMm ?? (preset === 'custom' ? options.customWidthMm ?? industrial.pageWidthMm ?? industrial.customWidthMm : industrial.pageWidthMm),
      defaultW,
      15,
      210
    );
    pageHeightMm = clampNum(
      options.pageHeightMm ?? (preset === 'custom' ? options.customHeightMm ?? industrial.pageHeightMm ?? industrial.customHeightMm : industrial.pageHeightMm),
      defaultH,
      10,
      297
    );
    singleLabelWidthMm = Math.max(
      10,
      (pageWidthMm - horizontalGapMm * (columnsCount - 1)) / columnsCount
    );
    singleLabelHeightMm = pageHeightMm;
  } else if (preset === 'custom') {
    const customW = clampNum(options.pageWidthMm ?? options.customWidthMm ?? industrial.pageWidthMm ?? industrial.customWidthMm, spec.widthMm, 15, 210);
    const customH = clampNum(options.pageHeightMm ?? options.customHeightMm ?? industrial.pageHeightMm ?? industrial.customHeightMm, spec.heightMm, 10, 297);
    if (columnsCount > 1) {
      pageWidthMm = customW;
      pageHeightMm = customH;
      singleLabelWidthMm = Math.max(
        10,
        (pageWidthMm - horizontalGapMm * (columnsCount - 1)) / columnsCount
      );
      singleLabelHeightMm = pageHeightMm;
    } else {
      pageWidthMm = customW;
      pageHeightMm = customH;
      singleLabelWidthMm = customW;
      singleLabelHeightMm = customH;
    }
  } else {
    // Fixed standard single-label roll preset (tag_50x25, tag_38x25, tag_50x35, swatch_60x40, bale_100x60)
    // If multi-column roll is explicitly enabled, total strip width scales across columns + gaps.
    singleLabelWidthMm = spec.widthMm;
    singleLabelHeightMm = spec.heightMm;
    pageWidthMm =
      columnsCount > 1
        ? singleLabelWidthMm * columnsCount + horizontalGapMm * (columnsCount - 1)
        : singleLabelWidthMm;
    pageHeightMm = singleLabelHeightMm;
  }

  const paddingMm = clampNum(options.paddingMm ?? industrial.labelPaddingMm, spec.paddingMm, 0.5, 10);
  const barcodeHeight = clampNum(options.barcodeHeight ?? industrial.barcodeHeightMm, spec.barcodeHeightMm, 4, 40);

  const isMultiColumnRow = !isSheet && (isZebra3Style || columnsCount > 1 || Boolean(options.orgNamePosition || options.pricePosition || options.cipherPosition));

  const showPrice = options.showPrice ?? industrial.defaultShowRetailPrice ?? true;
  const showStoreName = options.showStoreName ?? industrial.defaultShowStoreName ?? true;
  const showBarcodeNumber = options.showBarcodeNumber ?? industrial.showHumanReadableText ?? true;
  const showPriceCipher =
    (options.showPriceCipher ?? industrial.defaultShowPriceCipher ?? (cipher?.enabled !== false)) &&
    cipher?.enabled !== false;

  const orgNamePosition =
    options.orgNamePosition ??
    industrial.orgNamePosition ??
    (showStoreName ? (isMultiColumnRow ? 'left_vertical' : 'top_header') : 'hidden');
  const pricePosition =
    options.pricePosition ??
    industrial.pricePosition ??
    (showPrice ? (isMultiColumnRow ? 'top_large' : 'bottom_row') : 'hidden');
  const cipherPosition =
    options.cipherPosition ??
    industrial.cipherPosition ??
    (showPriceCipher ? (isMultiColumnRow ? 'right_vertical' : 'beside_code') : 'hidden');
  const namePosition =
    options.namePosition ??
    industrial.namePosition ??
    (industrial.defaultShowItemName === false ? 'hidden' : isMultiColumnRow ? 'bottom' : 'top');
  const barcodeNumberPosition =
    options.barcodeNumberPosition ??
    industrial.humanTextPosition ??
    (showBarcodeNumber ? 'below' : 'hidden');

  const printerDpi: 203 | 300 | 600 =
    industrial.printerDpi === 300 || industrial.printerDpi === 600 ? industrial.printerDpi : 203;

  return {
    preset,
    showPrice,
    showWidth: options.showWidth ?? industrial.defaultShowWidth ?? true,
    showColor: options.showColor ?? industrial.defaultShowColor ?? true,
    showCategory: options.showCategory ?? industrial.defaultShowCategory ?? true,
    showRollBatch: options.showRollBatch ?? industrial.defaultShowRollBatch ?? true,
    showHsnCode: options.showHsnCode ?? industrial.defaultShowHsnCode ?? false,
    showStoreName,
    showBarcodeNumber,
    showPriceCipher,
    showMfdExp: options.showMfdExp ?? false,
    columnsCount,
    borderStyle: options.borderStyle ?? industrial.borderStyle ?? 'none',
    horizontalGapMm,
    verticalGapMm,
    barcodeLineWidth: options.barcodeLineWidth ?? industrial.barcodeLineWidth ?? 'medium',
    pageWidthMm: Math.round(pageWidthMm * 100) / 100,
    pageHeightMm: Math.round(pageHeightMm * 100) / 100,
    singleLabelWidthMm: Math.round(singleLabelWidthMm * 100) / 100,
    singleLabelHeightMm: Math.round(singleLabelHeightMm * 100) / 100,
    priceFontSize: clampNum(options.priceFontSize ?? industrial.priceFontSize, 4, 1.5, 10),
    barcodeHeight,
    codeFontSize: clampNum(options.codeFontSize ?? industrial.codeFontSize, 2.8, 1.5, 7),
    nameFontSize: clampNum(options.nameFontSize ?? industrial.nameFontSize, 2.4, 1.4, 6),
    pcodeFontSize: clampNum(options.pcodeFontSize ?? industrial.pcodeFontSize, 2.6, 1.4, 6),
    bnameFontSize: clampNum(options.bnameFontSize ?? industrial.bnameFontSize, 1.8, 1.2, 5),
    paddingMm,
    styleName,
    organizationName:
      options.organizationName ??
      cipher?.organizationNameInBarcode ??
      settings?.businessName ??
      '',
    enableOrganizationName:
      options.enableOrganizationName ?? (cipher?.enableOrganizationName !== false && showStoreName),
    enablePriceCode:
      options.enablePriceCode ?? (cipher?.enablePriceCode !== false && showPriceCipher),
    enableProductName:
      options.enableProductName ?? (cipher?.enableProductName !== false && industrial.defaultShowItemName !== false),
    enableSerialNumber: options.enableSerialNumber ?? cipher?.enableSerialNumber === true,
    orgNamePosition,
    pricePosition,
    cipherPosition,
    namePosition,
    barcodeNumberPosition,
    isSheet,
    isMultiColumnRow,
    printerDpi,
    darknessBurn: clampNum(industrial.darknessBurn, 10, 1, 15),
    printSpeedIps: clampNum(industrial.printSpeedIps, 4, 2, 6),
    fontSizePx:
      preset === 'custom'
        ? singleLabelWidthMm < 40
          ? 8
          : singleLabelWidthMm >= 80
          ? 11
          : 9
        : spec.fontSizePx,
    sheetMarginXMm: spec.sheetMarginXMm ?? 0,
    sheetMarginYMm: spec.sheetMarginYMm ?? 0,
  };
}

// ----------------------------------------------------------------------
// ISO/IEC 15417 Code 128B Encoder (Real, Scannable Vector Barcodes)
// ----------------------------------------------------------------------
// Exact bar/space module width patterns for Code 128 symbol values 0..106.
// Values 0..105 sum to 11 modules (B S B S B S); Stop (106) sums to 13 modules (B S B S B S B).
const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', // 0-7
  '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222', // 8-15
  '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131', // 16-23
  '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321', // 24-31
  '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313', // 32-39
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', // 40-47
  '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321', // 48-55
  '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224', // 56-63
  '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114', // 64-71
  '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', // 72-79
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', // 80-87
  '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113', // 88-95
  '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412', // 96-103
  '211214', '211232', '2331112', // 104 (Start B), 105 (Start C), 106 (Stop)
];

const CODE128_START_B = 104;
const CODE128_STOP = 106;
const CODE128_QUIET_ZONE_MODULES = 10;

export interface EncodedCode128 {
  text: string;
  values: number[];
  checksum: number;
  pattern: string;
  totalModules: number;
  quietZoneModules: number;
}

/**
 * Encodes printable ASCII text (0x20–0x7E) into a valid ISO/IEC 15417 Code 128B symbol sequence.
 * Unsupported characters are replaced with safe ASCII equivalents so the output is always scannable.
 */
export function encodeCode128B(rawText: string): EncodedCode128 {
  const sanitized = String(rawText || '00000000')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
  const text = sanitized.length > 0 ? sanitized : '00000000';

  const values: number[] = [CODE128_START_B];
  let weightedSum = CODE128_START_B;

  for (let i = 0; i < text.length; i++) {
    const val = text.charCodeAt(i) - 32;
    values.push(val);
    weightedSum += val * (i + 1);
  }

  const checksum = weightedSum % 103;
  values.push(checksum);
  values.push(CODE128_STOP);

  const pattern = values.map((v) => CODE128_PATTERNS[v]).join('');
  let symbolModules = 0;
  for (let i = 0; i < pattern.length; i++) {
    symbolModules += pattern.charCodeAt(i) - 48;
  }

  return {
    text,
    values,
    checksum,
    pattern,
    totalModules: symbolModules + CODE128_QUIET_ZONE_MODULES * 2,
    quietZoneModules: CODE128_QUIET_ZONE_MODULES,
  };
}

/**
 * Generates a real, scanner-compliant ISO/IEC 15417 Code 128B SVG barcode
 * with exact integer module widths, 10x quiet zones, and full vertical bar fill.
 *
 * For 1D linear barcodes, vertical height is independent of horizontal X-dimension ratios:
 * `preserveAspectRatio="none"` on pure bar rects guarantees bars fill 100% of the requested
 * height with zero letterboxing/gaps while preserving exact horizontal bar:space ratios.
 * When `showText` is true, human-readable text is rendered in crisp unstretched HTML right below.
 */
export function generateBarcodeSvg(
  barcodeText: string,
  width = 180,
  height = 45,
  showText = true,
  moduleScale = 2
): string {
  const encoded = encodeCode128B(barcodeText);
  const scale = Math.max(1, Math.round(moduleScale));
  const safeHeight = Math.max(12, Math.round(height));
  const textAreaHeight = showText ? Math.min(13, Math.max(9, Math.round(safeHeight * 0.24))) : 0;
  const barHeight = Math.max(10, safeHeight - textAreaHeight);

  const totalSvgWidth = encoded.totalModules * scale;
  const viewBoxHeight = 100;
  let x = encoded.quietZoneModules * scale;
  let barsHtml = '';

  for (let i = 0; i < encoded.pattern.length; i++) {
    const w = (encoded.pattern.charCodeAt(i) - 48) * scale;
    if (i % 2 === 0) {
      barsHtml += `<rect x="${x}" y="0" width="${w}" height="${viewBoxHeight}" fill="#000"/>`;
    }
    x += w;
  }

  const maxAttrWidth = !showText && Number.isFinite(width) && width > 0 ? `width="${width}"` : '';
  const barsSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalSvgWidth} ${viewBoxHeight}" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Barcode ${escapeHtml(encoded.text)}" ${maxAttrWidth} style="width:100%;height:${showText ? '100%' : `${safeHeight}px`};max-height:${showText ? `${barHeight}px` : '100%'};display:block;margin:0;background:#fff;"><rect x="0" y="0" width="${totalSvgWidth}" height="${viewBoxHeight}" fill="#fff"/>${barsHtml}</svg>`;

  if (!showText) {
    return barsSvg;
  }

  const fontSize = Math.max(8, Math.min(11, Math.round(textAreaHeight * 0.9)));
  return `<div style="width:100%;height:100%;max-height:${safeHeight}px;display:flex;flex-direction:column;align-items:stretch;justify-content:center;gap:1px;background:#fff;line-height:1;">` +
    `<div style="flex:1 1 auto;min-height:10px;height:${barHeight}px;width:100%;overflow:hidden;">${barsSvg}</div>` +
    `<div style="flex:0 0 auto;text-align:center;font-size:${fontSize}px;line-height:1;font-family:'Courier New',Courier,monospace;font-weight:700;color:#000;letter-spacing:0.4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(encoded.text)}</div>` +
    `</div>`;
}

function escapeHtml(text?: string): string {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getCipherTextForFabric(
  fabric: FabricItem,
  settings: StoreSettings,
  showCipher: boolean
): string {
  if (!showCipher) return '';
  const cipherConfig = settings.barcodeCipher;
  const targetPriceVal =
    cipherConfig?.targetPrice === 'retail_price'
      ? fabric.retailPrice
      : cipherConfig?.targetPrice === 'wholesale_price'
      ? fabric.wholesalePrice || fabric.retailPrice * 0.85
      : fabric.costPrice;
  return encodePriceToCipher(targetPriceVal, cipherConfig);
}

function getModuleScaleForLineWidth(lineWidth: 'thin' | 'medium' | 'thick'): number {
  if (lineWidth === 'thin') return 1;
  if (lineWidth === 'thick') return 3;
  return 2;
}

/**
 * Generates the standardized HTML for printable barcode labels based on selected preset,
 * saved industrial barcode settings, and items.
 */
export function generateBarcodesHtml(
  items: BarcodePrintItem[],
  options: BarcodePrintOptions,
  settings: StoreSettings,
  _location: Location
): string {
  const currency = getCurrencySymbol(settings);
  const resolved = resolveEffectiveBarcodeOptions(options, settings);
  const cipherConfig = settings.barcodeCipher;

  // Expand all items based on their requested quantity (consistent cap across all UI screens)
  const expandedList: FabricItem[] = [];
  items.forEach((it) => {
    const count = Math.max(1, Math.min(MAX_BARCODE_COPIES_PER_ITEM, Math.round(it.quantity || 1)));
    for (let c = 0; c < count; c++) {
      expandedList.push(it.fabric);
    }
  });

  const orgName = resolved.organizationName || cipherConfig?.organizationNameInBarcode || settings.businessName || '';
  const moduleScale = getModuleScaleForLineWidth(resolved.barcodeLineWidth);

  const borderCss =
    resolved.borderStyle === 'solid_hairline'
      ? 'border: 0.5px solid #666;'
      : resolved.borderStyle === 'dashed'
      ? 'border: 0.75px dashed #888;'
      : 'border: none;';

  // Unified multi-column / positioned label renderer (handles 1, 2, or 3 columns properly!)
  if (resolved.isMultiColumnRow && !resolved.isSheet) {
    const cols = resolved.columnsCount;
    const gapMm = resolved.horizontalGapMm;
    const rows: FabricItem[][] = [];
    for (let i = 0; i < expandedList.length; i += cols) {
      rows.push(expandedList.slice(i, i + cols));
    }

    const totalGapWidthMm = gapMm * Math.max(0, cols - 1);
    const colWidthCss =
      cols === 1
        ? '100%'
        : totalGapWidthMm > 0
        ? `calc((100% - ${totalGapWidthMm}mm) / ${cols})`
        : `calc(100% / ${cols})`;

    const rowsHtml = rows
      .map((rowItems, rowIndex) => {
        const isLastRow = rowIndex === rows.length - 1;
        const labelsHtml = rowItems
          .map((fabric) => {
            const barcodeValue = fabric.barcode || fabric.code;
            const barcodeSvg = generateBarcodeSvg(barcodeValue, 0, Math.round(resolved.barcodeHeight * 4), false, moduleScale);
            const cipherText = getCipherTextForFabric(fabric, settings, resolved.showPriceCipher && resolved.enablePriceCode);
            const formattedPrice = `${currency}${Number(fabric.retailPrice || 0).toLocaleString('en-IN', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`;

            const {
              orgNamePosition: orgNamePos,
              pricePosition: pricePos,
              cipherPosition: cipherPos,
              namePosition: namePos,
              barcodeNumberPosition: codePos,
              priceFontSize,
              barcodeHeight: barcodeHeightMm,
              codeFontSize,
              nameFontSize,
              pcodeFontSize,
              bnameFontSize,
              paddingMm,
              enableOrganizationName: enableOrgName,
              enablePriceCode,
              enableProductName,
              showPrice,
              showBarcodeNumber,
            } = resolved;

            // Top items
            let topElements = '';
            if (orgNamePos === 'top_header' && enableOrgName && orgName) {
              topElements += `<div style="text-align:center;font-size:${bnameFontSize}mm;font-weight:800;text-transform:uppercase;color:#000;letter-spacing:0.4px;line-height:1.1;margin-bottom:0.2mm;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(orgName)}</div>`;
            }
            if (namePos === 'top' && enableProductName) {
              topElements += `<div style="text-align:center;font-size:${nameFontSize}mm;font-weight:700;line-height:1.1;color:#000;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:0.2mm;">${escapeHtml(fabric.name)}</div>`;
            }
            if (pricePos === 'top_large' && showPrice) {
              topElements += `<div style="text-align:center;font-weight:800;font-size:${priceFontSize}mm;line-height:1.1;color:#000;display:flex;align-items:center;justify-content:center;gap:1.2mm;"><span>${formattedPrice}</span>${
                cipherPos === 'top_badge' && enablePriceCode && cipherText
                  ? `<span style="font-family:monospace;font-size:${pcodeFontSize}mm;font-weight:900;background:#000;color:#fff;padding:0.1mm 0.9mm;border-radius:0.4mm;">${escapeHtml(cipherText)}</span>`
                  : ''
              }</div>`;
            }

            // Left side
            let leftElement = '';
            if (orgNamePos === 'left_vertical' && enableOrgName && orgName) {
              leftElement = `<div style="writing-mode:vertical-rl;font-size:${bnameFontSize}mm;font-weight:700;text-transform:uppercase;letter-spacing:0.3px;line-height:1;height:100%;display:flex;align-items:center;justify-content:center;color:#000;white-space:nowrap;">${escapeHtml(orgName)}</div>`;
            } else if (cipherPos === 'left_vertical' && enablePriceCode && cipherText) {
              leftElement = `<div style="writing-mode:vertical-rl;font-size:${pcodeFontSize}mm;font-weight:800;font-family:monospace;letter-spacing:0.4px;line-height:1;height:100%;display:flex;align-items:center;justify-content:center;color:#000;white-space:nowrap;">${escapeHtml(cipherText)}</div>`;
            }

            // Barcode text above/below (tight gap directly against bars)
            let centerCodeAbove = '';
            let centerCodeBelow = '';
            if (codePos === 'above' && showBarcodeNumber) {
              centerCodeAbove = `<div style="font-family:monospace;font-size:${codeFontSize}mm;font-weight:800;line-height:1;text-align:center;color:#000;margin-bottom:0.25mm;letter-spacing:0.3px;">${escapeHtml(barcodeValue)}</div>`;
            }
            if (codePos === 'below' && showBarcodeNumber) {
              if (cipherPos === 'beside_code' && enablePriceCode && cipherText) {
                centerCodeBelow = `<div style="display:flex;align-items:center;justify-content:center;gap:0.8mm;margin-top:0.25mm;line-height:1;"><span style="font-family:monospace;font-size:${codeFontSize}mm;font-weight:800;color:#000;">${escapeHtml(barcodeValue)}</span><span style="font-family:monospace;font-size:${pcodeFontSize}mm;font-weight:900;background:#000;color:#fff;padding:0.1mm 0.7mm;border-radius:0.4mm;">${escapeHtml(cipherText)}</span></div>`;
              } else {
                centerCodeBelow = `<div style="font-family:monospace;font-size:${codeFontSize}mm;font-weight:800;line-height:1;text-align:center;color:#000;margin-top:0.25mm;letter-spacing:0.3px;">${escapeHtml(barcodeValue)}</div>`;
              }
            }

            // Right side
            let rightElement = '';
            if (cipherPos === 'right_vertical' && enablePriceCode && cipherText) {
              rightElement = `<div style="writing-mode:vertical-rl;font-size:${pcodeFontSize}mm;font-weight:800;font-family:monospace;letter-spacing:0.4px;line-height:1;height:100%;display:flex;align-items:center;justify-content:center;color:#000;white-space:nowrap;">${escapeHtml(cipherText)}</div>`;
            } else if (orgNamePos === 'right_vertical' && enableOrgName && orgName) {
              rightElement = `<div style="writing-mode:vertical-rl;font-size:${bnameFontSize}mm;font-weight:700;text-transform:uppercase;letter-spacing:0.3px;line-height:1;height:100%;display:flex;align-items:center;justify-content:center;color:#000;white-space:nowrap;">${escapeHtml(orgName)}</div>`;
            } else if (pricePos === 'right_vertical' && showPrice) {
              rightElement = `<div style="writing-mode:vertical-rl;font-size:${priceFontSize}mm;font-weight:800;line-height:1;height:100%;display:flex;align-items:center;justify-content:center;color:#000;white-space:nowrap;">${formattedPrice}</div>`;
            }

            // Optional compact metadata line (only when explicitly enabled & space permits)
            const extraMetaParts: string[] = [];
            if (resolved.showRollBatch && (fabric.rollId || fabric.batchNumber)) {
              extraMetaParts.push(`R:${fabric.rollId || 'STD'}`);
            }
            if (resolved.showWidth && fabric.widthInches) {
              extraMetaParts.push(`${fabric.widthInches}"W`);
            }
            if (resolved.showCategory && fabric.category) {
              extraMetaParts.push(fabric.category);
            }
            if (resolved.showMfdExp && fabric.expiryDate) {
              extraMetaParts.push(`EXP:${fabric.expiryDate}`);
            }
            const extraMetaHtml =
              extraMetaParts.length > 0 && resolved.singleLabelHeightMm >= 28
                ? `<div style="text-align:center;font-size:${Math.max(1.4, nameFontSize - 0.5)}mm;font-family:monospace;color:#222;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(extraMetaParts.join(' · '))}</div>`
                : '';

            // Bottom items
            let bottomElements = '';
            if (namePos === 'bottom' && enableProductName) {
              bottomElements += `<div style="text-align:center;font-size:${nameFontSize}mm;font-weight:700;line-height:1.1;color:#000;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(fabric.name)}</div>`;
            }
            bottomElements += extraMetaHtml;
            if (pricePos === 'bottom_row' || cipherPos === 'bottom' || orgNamePos === 'bottom') {
              bottomElements += `<div style="display:flex;align-items:center;justify-content:space-between;gap:1mm;margin-top:0.2mm;">${
                orgNamePos === 'bottom' && enableOrgName && orgName
                  ? `<span style="font-size:${bnameFontSize}mm;font-weight:700;text-transform:uppercase;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(orgName)}</span>`
                  : '<span></span>'
              }${
                cipherPos === 'bottom' && enablePriceCode && cipherText
                  ? `<span style="font-family:monospace;font-size:${pcodeFontSize}mm;font-weight:900;background:#000;color:#fff;padding:0.15mm 0.8mm;border-radius:0.4mm;">${escapeHtml(cipherText)}</span>`
                  : ''
              }${
                pricePos === 'bottom_row' && showPrice
                  ? `<span style="font-weight:800;font-size:${priceFontSize}mm;color:#000;">${formattedPrice}</span>`
                  : ''
              }</div>`;
            }

            return `
              <div class="zebra3-label barcode-label" style="width:${colWidthCss};height:100%;box-sizing:border-box;${borderCss}padding:${paddingMm}mm;display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;background:#fff;">
                ${topElements}
                <div style="display:flex;align-items:center;justify-content:space-between;width:100%;flex:1;margin:0.2mm 0;overflow:hidden;min-height:0;">
                  ${leftElement}
                  <div style="display:flex;flex-direction:column;align-items:stretch;justify-content:center;flex:1;min-width:0;padding:0 0.4mm;height:100%;gap:0;">
                    ${centerCodeAbove}
                    <div style="height:${barcodeHeightMm}mm;width:100%;flex:0 0 auto;display:block;overflow:hidden;line-height:0;">
                      ${barcodeSvg}
                    </div>
                    ${centerCodeBelow}
                  </div>
                  ${rightElement}
                </div>
                ${bottomElements}
              </div>
            `;
          })
          .join('');

        return `
          <div class="zebra3-page-row" style="width:${resolved.pageWidthMm}mm;height:${resolved.pageHeightMm}mm;display:flex;gap:${gapMm}mm;box-sizing:border-box;${
            isLastRow ? '' : 'page-break-after:always;break-after:page;'
          }margin-bottom:${isLastRow ? 0 : resolved.verticalGapMm}mm;">
            ${labelsHtml}
          </div>
        `;
      })
      .join('');

    return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Barcode Labels - ${expandedList.length} tags (${resolved.styleName})</title>
    <style>
      @page {
        size: ${resolved.pageWidthMm}mm ${resolved.pageHeightMm}mm;
        margin: 0mm;
      }
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #fff;
        color: #000;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .zebra3-container { display: flex; flex-direction: column; }
      @media print {
        body { background: none; }
        .no-print { display: none !important; }
        .zebra3-page-row { margin-bottom: 0 !important; }
      }
    </style>
  </head>
  <body>
    <div class="zebra3-container">
      ${rowsHtml}
    </div>
  </body>
</html>`;
  }

  // Standard single-label thermal roll & A4 24-sticker sheet layout
  const labelWidthMm = resolved.singleLabelWidthMm;
  const labelHeightMm = resolved.singleLabelHeightMm;
  const barcodeHeightPx = Math.max(
    18,
    Math.round(resolved.barcodeHeight * (resolved.isSheet ? 3.5 : 3.2))
  );

  const labelCardsHtml = expandedList
    .map((fabric) => {
      const barcodeValue = fabric.barcode || fabric.code;
      const barcodeSvg = generateBarcodeSvg(
        barcodeValue,
        0,
        barcodeHeightPx,
        resolved.showBarcodeNumber && resolved.barcodeNumberPosition !== 'hidden',
        moduleScale
      );
      const cipherText = getCipherTextForFabric(fabric, settings, resolved.showPriceCipher && resolved.enablePriceCode);

      return `
        <div class="barcode-label">
          ${
            resolved.showStoreName && resolved.enableOrganizationName && orgName
              ? `<div class="store-header truncate">${escapeHtml(orgName)}</div>`
              : ''
          }
          ${
            resolved.enableProductName
              ? `<div class="fabric-title truncate">${escapeHtml(fabric.name)}</div>`
              : ''
          }
          <div class="barcode-wrapper" style="height:${resolved.barcodeHeight}mm;">
            ${barcodeSvg}
          </div>
          <div class="meta-row">
            <span class="code-badge">[${escapeHtml(fabric.code)}]</span>
            ${resolved.showCategory ? `<span class="cat-badge truncate">${escapeHtml(fabric.category)}</span>` : ''}
            ${resolved.showWidth && fabric.widthInches ? `<span>${fabric.widthInches}" W</span>` : ''}
            ${cipherText ? `<span class="cipher-badge" title="Cost Code Cipher">${escapeHtml(cipherText)}</span>` : ''}
          </div>
          ${
            resolved.showMfdExp && (fabric.mfdDate || fabric.expiryDate)
              ? `<div class="meta-row" style="font-size:72%;font-family:monospace;color:#111;margin-top:0.5px;">${
                  fabric.mfdDate ? `<span>MFD:${escapeHtml(fabric.mfdDate)}</span>` : '<span></span>'
                }${fabric.expiryDate ? `<span style="font-weight:800;">EXP:${escapeHtml(fabric.expiryDate)}</span>` : ''}</div>`
              : ''
          }
          <div class="bottom-row">
            ${
              resolved.showRollBatch
                ? `<span class="roll-info truncate">Roll:${escapeHtml(fabric.rollId || 'STD')} · ${escapeHtml(fabric.batchNumber || 'B-01')}</span>`
                : resolved.showColor
                ? `<span class="roll-info truncate">${escapeHtml(fabric.color || '')}</span>`
                : '<span></span>'
            }
            <div class="price-side">
              ${
                (fabric.discountValue !== undefined && fabric.discountValue > 0) ||
                Boolean(fabric.isOfferItem && fabric.offerDiscountPercent)
                  ? `<span class="disc-pill">${
                      fabric.discountType === 'fixed'
                        ? `-${currency}${Number(fabric.discountValue || 0).toFixed(2)}`
                        : `-${fabric.discountValue || fabric.offerDiscountPercent}%`
                    }</span>`
                  : ''
              }
              ${
                resolved.showPrice
                  ? `<span class="price-tag">${currency}${Number(fabric.retailPrice || 0).toFixed(2)}/${escapeHtml(fabric.unit || 'm')}</span>`
                  : !resolved.showPrice && cipherText
                  ? `<span class="cipher-tag">${escapeHtml(cipherText)}</span>`
                  : ''
              }
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  const pageSizeCss = resolved.isSheet
    ? 'A4 portrait'
    : `${labelWidthMm}mm ${labelHeightMm}mm`;
  const pageMarginCss = resolved.isSheet
    ? `${resolved.sheetMarginYMm}mm ${resolved.sheetMarginXMm}mm`
    : '0mm';
  const printBorderCss =
    resolved.borderStyle === 'solid_hairline'
      ? 'border: 0.5px solid #666;'
      : resolved.borderStyle === 'dashed'
      ? 'border: 0.75px dashed #888;'
      : 'border: none;';

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Barcode Labels - ${expandedList.length} tags</title>
    <style>
      @page {
        size: ${pageSizeCss};
        margin: ${pageMarginCss};
      }
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #fff;
        color: #000;
        font-size: ${resolved.fontSizePx}px;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .labels-container {
        ${
          resolved.isSheet
            ? `display: grid;
               grid-template-columns: repeat(${BARCODE_LABEL_PRESETS.sheet_a4_24.sheetCols || 3}, ${labelWidthMm}mm);
               column-gap: ${resolved.horizontalGapMm}mm;
               row-gap: ${resolved.verticalGapMm}mm;
               justify-content: center;
               align-content: start;`
            : `display: flex;
               flex-direction: column;`
        }
      }
      .barcode-label {
        width: ${labelWidthMm}mm;
        height: ${labelHeightMm}mm;
        padding: ${resolved.paddingMm}mm;
        background: #fff;
        ${resolved.borderStyle === 'none' && resolved.isSheet ? 'border: 0.4px dashed #cbd5e1;' : borderCss}
        page-break-inside: avoid;
        break-inside: avoid;
        ${resolved.isSheet ? '' : 'page-break-after: always; break-after: page;'}
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        overflow: hidden;
      }
      ${resolved.isSheet ? '' : '.barcode-label:last-child { page-break-after: auto; break-after: auto; }'}
      .store-header {
        font-size: 80%;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.4px;
        color: #111;
        text-align: center;
        line-height: 1.1;
      }
      .fabric-title {
        font-size: 95%;
        font-weight: 700;
        line-height: 1.12;
        color: #000;
        text-align: center;
      }
      .barcode-wrapper {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        margin: 0.5mm 0;
        overflow: hidden;
      }
      .meta-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 78%;
        color: #111;
        font-weight: 600;
        line-height: 1.15;
        gap: 2px;
      }
      .code-badge { font-family: monospace; font-weight: 700; }
      .cat-badge { max-width: 45%; }
      .cipher-badge {
        font-family: monospace;
        font-weight: 900;
        letter-spacing: 0.5px;
        background: #000;
        color: #fff;
        padding: 0.5px 3px;
        border-radius: 2px;
        font-size: 80%;
        display: inline-block;
      }
      .bottom-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        border-top: 1px solid #111;
        padding-top: 1.5px;
        margin-top: 1px;
        font-size: 85%;
        gap: 2px;
      }
      .price-side { display: flex; align-items: center; gap: 3px; flex-shrink: 0; }
      .disc-pill {
        display: inline-block;
        background: #000;
        color: #fff;
        font-size: 74%;
        font-weight: 800;
        padding: 0.5px 3px;
        border-radius: 2px;
      }
      .roll-info { font-size: 78%; color: #333; font-family: monospace; }
      .price-tag { font-weight: 800; font-size: 108%; color: #000; white-space: nowrap; }
      .cipher-tag {
        font-family: monospace;
        font-weight: 800;
        font-size: 92%;
        background: #000;
        color: #fff;
        padding: 1px 4px;
        border-radius: 2px;
      }
      .truncate { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      @media print {
        body { background: none; }
        .no-print { display: none !important; }
        .barcode-label { ${printBorderCss} }
      }
    </style>
  </head>
  <body>
    <div class="labels-container">
      ${labelCardsHtml}
    </div>
  </body>
</html>`;
}

/**
 * Universal print executor for barcode tags
 */
export function executePrintBarcodes(
  items: BarcodePrintItem[],
  options: BarcodePrintOptions,
  settings: StoreSettings,
  location: Location
): boolean {
  try {
    const html = generateBarcodesHtml(items, options, settings, location);
    return printHtmlDocument(html, 'Barcode_Labels');
  } catch (err) {
    console.error('Print barcodes failed:', err);
    return false;
  }
}

function dotsPerMm(dpi: 203 | 300 | 600): number {
  if (dpi === 600) return 600 / 25.4;
  if (dpi === 300) return 300 / 25.4;
  return 8; // 203.2 DPI standard Zebra/TSC = 8 dots/mm
}

function mmToDots(mm: number, dpi: 203 | 300 | 600): number {
  return Math.max(0, Math.round(mm * dotsPerMm(dpi)));
}

/**
 * Generates DPI-accurate raw Zebra ZPL II programming commands matching the resolved label layout.
 */
export function generateZplScript(
  items: BarcodePrintItem[],
  settings: StoreSettings,
  options: BarcodePrintOptions
): string {
  const currency = getCurrencySymbol(settings);
  const resolved = resolveEffectiveBarcodeOptions(options, settings);
  const dpi = resolved.printerDpi;
  const cols = resolved.isSheet ? 1 : resolved.columnsCount;

  const pageWidthDots = mmToDots(resolved.pageWidthMm, dpi);
  const pageHeightDots = mmToDots(resolved.pageHeightMm, dpi);
  const singleWidthDots = mmToDots(resolved.singleLabelWidthMm, dpi);
  const gapDots = mmToDots(resolved.horizontalGapMm, dpi);
  const padDots = mmToDots(resolved.paddingMm, dpi);
  const barcodeHeightDots = Math.max(24, mmToDots(resolved.barcodeHeight, dpi));
  const scaleFactor = dpi === 600 ? 3 : dpi === 300 ? 1.5 : 1;
  const moduleDots = Math.max(
    1,
    Math.round(getModuleScaleForLineWidth(resolved.barcodeLineWidth) * scaleFactor)
  );
  const fontSmall = Math.max(14, Math.round(18 * scaleFactor));
  const fontMed = Math.max(18, Math.round(22 * scaleFactor));
  const fontPrice = Math.max(20, Math.round(26 * scaleFactor));
  const orgName = resolved.organizationName || settings.barcodeCipher?.organizationNameInBarcode || settings.businessName || '';

  // Expand queue into rows of `cols` labels so multi-column rolls print accurately
  const expanded: FabricItem[] = [];
  items.forEach(({ fabric, quantity }) => {
    const qty = Math.max(1, Math.min(MAX_BARCODE_COPIES_PER_ITEM, Math.round(quantity || 1)));
    for (let i = 0; i < qty; i++) expanded.push(fabric);
  });

  const blocks: string[] = [];
  for (let i = 0; i < expanded.length; i += cols) {
    const row = expanded.slice(i, i + cols);
    let block = `^XA\n^CI28\n^PW${pageWidthDots}\n^LL${pageHeightDots}\n^LH0,0\n^MD${Math.round(resolved.darknessBurn)}\n^PR${Math.round(resolved.printSpeedIps)}\n`;

    row.forEach((fabric, colIdx) => {
      const originX = colIdx * (singleWidthDots + gapDots) + padDots;
      const contentW = Math.max(80, singleWidthDots - padDots * 2);
      const barcodeVal = String(fabric.barcode || fabric.code || '').trim();
      const cipherVal = getCipherTextForFabric(fabric, settings, resolved.showPriceCipher && resolved.enablePriceCode);
      const showHuman = resolved.showBarcodeNumber && resolved.barcodeNumberPosition !== 'hidden';
      let cursorY = Math.max(6, padDots);

      if (resolved.showStoreName && resolved.enableOrganizationName && orgName) {
        block += `^FO${originX},${cursorY}^A0N,${fontSmall},${fontSmall}^FB${contentW},1,0,C^FD${escapeZpl(orgName)}^FS\n`;
        cursorY += fontSmall + Math.round(3 * scaleFactor);
      }
      if (resolved.enableProductName) {
        block += `^FO${originX},${cursorY}^A0N,${fontMed},${fontMed}^FB${contentW},1,0,C^FD${escapeZpl(fabric.name)}^FS\n`;
        cursorY += fontMed + Math.round(4 * scaleFactor);
      }

      const maxBcH = Math.max(24, pageHeightDots - cursorY - (resolved.showPrice || resolved.showRollBatch ? fontPrice + fontSmall + Math.round(12 * scaleFactor) : Math.round(16 * scaleFactor)));
      const effectiveBcH = Math.min(barcodeHeightDots, maxBcH);
      block += `^FO${originX},${cursorY}^BY${moduleDots},2,${effectiveBcH}^BCN,${effectiveBcH},${showHuman ? 'Y' : 'N'},N,N^FD${escapeZpl(barcodeVal)}^FS\n`;
      cursorY += effectiveBcH + (showHuman ? fontSmall + Math.round(6 * scaleFactor) : Math.round(6 * scaleFactor));

      const metaLeft = `[${escapeZpl(fabric.code)}]${resolved.showWidth && fabric.widthInches ? ` ${fabric.widthInches}"W` : ''}`;
      block += `^FO${originX},${cursorY}^A0N,${fontSmall},${fontSmall}^FD${metaLeft}^FS\n`;
      if (cipherVal) {
        block += `^FO${originX},${cursorY}^A0N,${fontSmall},${fontSmall}^FB${contentW},1,0,R^FD${escapeZpl(cipherVal)}^FS\n`;
      }
      cursorY += fontSmall + Math.round(4 * scaleFactor);

      if (resolved.showRollBatch) {
        block += `^FO${originX},${cursorY}^A0N,${fontSmall},${fontSmall}^FDRoll:${escapeZpl(fabric.rollId || 'STD')}^FS\n`;
      }
      if (resolved.showPrice) {
        block += `^FO${originX},${cursorY}^A0N,${fontPrice},${fontPrice}^FB${contentW},1,0,R^FD${escapeZpl(`${currency}${Number(fabric.retailPrice || 0).toFixed(2)}`) }^FS\n`;
      }
    });

    block += '^PQ1,0,1,Y\n^XZ';
    blocks.push(block);
  }

  return blocks.join('\n');
}

/**
 * Generates DPI-accurate raw TSC TSPL/TSPL2 programming commands matching the resolved label layout.
 */
export function generateTsplScript(
  items: BarcodePrintItem[],
  settings: StoreSettings,
  options: BarcodePrintOptions
): string {
  const currency = getCurrencySymbol(settings);
  const resolved = resolveEffectiveBarcodeOptions(options, settings);
  const dpi = resolved.printerDpi;
  const cols = resolved.isSheet ? 1 : resolved.columnsCount;

  const singleWidthDots = mmToDots(resolved.singleLabelWidthMm, dpi);
  const pageHeightDots = mmToDots(resolved.pageHeightMm, dpi);
  const gapDots = mmToDots(resolved.horizontalGapMm, dpi);
  const padDots = mmToDots(resolved.paddingMm, dpi);
  const barcodeHeightDots = Math.max(24, mmToDots(resolved.barcodeHeight, dpi));
  const scaleFactor = dpi === 600 ? 3 : dpi === 300 ? 1.5 : 1;
  const narrowDots = Math.max(
    1,
    Math.round(getModuleScaleForLineWidth(resolved.barcodeLineWidth) * scaleFactor)
  );
  const orgName = resolved.organizationName || settings.barcodeCipher?.organizationNameInBarcode || settings.businessName || '';
  const showHuman = resolved.showBarcodeNumber && resolved.barcodeNumberPosition !== 'hidden' ? 1 : 0;
  const lineStep = Math.round(22 * scaleFactor);

  const expanded: FabricItem[] = [];
  items.forEach(({ fabric, quantity }) => {
    const qty = Math.max(1, Math.min(MAX_BARCODE_COPIES_PER_ITEM, Math.round(quantity || 1)));
    for (let i = 0; i < qty; i++) expanded.push(fabric);
  });

  const header = [
    `SIZE ${resolved.pageWidthMm} mm, ${resolved.pageHeightMm} mm`,
    `GAP ${resolved.verticalGapMm} mm, 0 mm`,
    `DENSITY ${Math.round(resolved.darknessBurn)}`,
    `SPEED ${Math.round(resolved.printSpeedIps)}`,
    'DIRECTION 1',
    'REFERENCE 0,0',
  ].join('\n');

  const chunks: string[] = [];
  for (let i = 0; i < expanded.length; i += cols) {
    const row = expanded.slice(i, i + cols);
    let body = 'CLS\n';

    row.forEach((fabric, colIdx) => {
      const originX = colIdx * (singleWidthDots + gapDots) + padDots;
      const barcodeVal = String(fabric.barcode || fabric.code || '').trim();
      const cipherVal = getCipherTextForFabric(fabric, settings, resolved.showPriceCipher && resolved.enablePriceCode);
      let cursorY = Math.max(6, padDots);

      if (resolved.showStoreName && resolved.enableOrganizationName && orgName) {
        body += `TEXT ${originX},${cursorY},"0",0,1,1,"${escapeTspl(orgName)}"\n`;
        cursorY += lineStep;
      }
      if (resolved.enableProductName) {
        body += `TEXT ${originX},${cursorY},"0",0,1,1,"${escapeTspl(fabric.name)}"\n`;
        cursorY += lineStep;
      }

      const maxBcH = Math.max(24, pageHeightDots - cursorY - lineStep * 2 - 12);
      const effectiveBcH = Math.min(barcodeHeightDots, maxBcH);
      body += `BARCODE ${originX},${cursorY},"128",${effectiveBcH},${showHuman},0,${narrowDots},${narrowDots * 2},"${escapeTspl(barcodeVal)}"\n`;
      cursorY += effectiveBcH + (showHuman ? lineStep + 4 : 6);

      const metaLine = `[${fabric.code}]${resolved.showWidth && fabric.widthInches ? ` ${fabric.widthInches}"W` : ''}${cipherVal ? ` ${cipherVal}` : ''}`;
      body += `TEXT ${originX},${cursorY},"0",0,1,1,"${escapeTspl(metaLine)}"\n`;
      cursorY += lineStep;

      const footerParts: string[] = [];
      if (resolved.showRollBatch) footerParts.push(`Roll:${fabric.rollId || 'STD'}`);
      if (resolved.showPrice) footerParts.push(`${currency}${Number(fabric.retailPrice || 0).toFixed(2)}`);
      if (footerParts.length > 0) {
        body += `TEXT ${originX},${cursorY},"0",0,1,1,"${escapeTspl(footerParts.join('  '))}"\n`;
      }
    });

    body += 'PRINT 1,1';
    chunks.push(body);
  }

  return `${header}\n${chunks.join('\n')}\n`;
}

function escapeZpl(str: string): string {
  return String(str || '').replace(/[\^~\r\n]/g, ' ').trim();
}

function escapeTspl(str: string): string {
  return String(str || '').replace(/["\r\n]/g, ' ').trim();
}
