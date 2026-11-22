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

  // Live Pre-Print Adjuster Attributes (from Image 2)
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

/**
 * Generates deterministic, crisp SVG barcode lines for Code 128 / EAN style representation
 */
export function generateBarcodeSvg(
  barcodeText: string,
  width = 180,
  height = 45,
  showText = true
): string {
  const clean = (barcodeText || '00000000').replace(/[^a-zA-Z0-9-]/g, '');
  // Deterministic bar widths based on char codes
  let barsHtml = '';
  let currentX = 6;
  const barHeight = showText ? Math.max(12, height - 12) : height;

  // Start guard
  barsHtml += `<rect x="${currentX}" y="0" width="2" height="${barHeight}" fill="#000" />`;
  barsHtml += `<rect x="${currentX + 3}" y="0" width="1" height="${barHeight}" fill="#000" />`;
  currentX += 6;

  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    const w1 = (code % 3) + 1;
    const w2 = ((code >> 1) % 2) + 1;
    const w3 = ((code >> 2) % 3) + 1;

    barsHtml += `<rect x="${currentX}" y="0" width="${w1}" height="${barHeight}" fill="#000" />`;
    currentX += w1 + 1.5;
    barsHtml += `<rect x="${currentX}" y="0" width="${w2}" height="${barHeight}" fill="#000" />`;
    currentX += w2 + 2;
    barsHtml += `<rect x="${currentX}" y="0" width="${w3}" height="${barHeight}" fill="#000" />`;
    currentX += w3 + 1.5;
  }

  // Stop guard
  barsHtml += `<rect x="${currentX}" y="0" width="2" height="${barHeight}" fill="#000" />`;
  barsHtml += `<rect x="${currentX + 3}" y="0" width="2" height="${barHeight}" fill="#000" />`;
  const totalSvgWidth = Math.max(width, currentX + 6);

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalSvgWidth} ${height}" preserveAspectRatio="none" style="width: 100%; height: 100%; display: block; margin: 0 auto;">
      ${barsHtml}
      ${
        showText
          ? `<text x="${totalSvgWidth / 2}" y="${height - 1}" text-anchor="middle" font-size="9" font-family="monospace" fill="#222" font-weight="bold">${escapeHtml(clean)}</text>`
          : ''
      }
    </svg>
  `;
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

/**
 * Generates the HTML for printable barcode labels based on selected preset and items
 */
export function generateBarcodesHtml(
  items: BarcodePrintItem[],
  options: BarcodePrintOptions,
  settings: StoreSettings,
  location: Location
): string {
  const currency = getCurrencySymbol(settings);
  const isZebra3 = options.styleName === 'Zebra3' || (options.columnsCount === 3 && Boolean(options.pageWidthMm));
  const isSheet = options.preset === 'sheet_a4_24';
  const is50x25 = options.preset === 'tag_50x25';
  const is60x40 = options.preset === 'swatch_60x40';
  const is100x60 = options.preset === 'bale_100x60';
  const is38x25 = options.preset === 'tag_38x25';
  const is50x35 = options.preset === 'tag_50x35';
  const isCustom = options.preset === 'custom';

  // Live pre-print parameters
  const pageWidthMm = options.pageWidthMm || (isZebra3 ? 112 : 50);
  const pageHeightMm = options.pageHeightMm || (isZebra3 ? 24.5 : 25);
  const priceFontSize = options.priceFontSize ?? 4;
  const barcodeHeightMm = options.barcodeHeight ?? 8;
  const codeFontSize = options.codeFontSize ?? 3.2;
  const nameFontSize = options.nameFontSize ?? 2.5;
  const pcodeFontSize = options.pcodeFontSize ?? 3;
  const bnameFontSize = options.bnameFontSize ?? 1.8;
  const paddingMm = options.paddingMm ?? 2;

  // Sizing styles
  let labelWidth = isZebra3 ? `${pageWidthMm}mm` : '50mm';
  let labelHeight = `${pageHeightMm}mm`;
  let labelPadding = `${paddingMm}mm`;
  let fontSize = '9px';

  if (is60x40) {
    labelWidth = '60mm';
    labelHeight = '40mm';
    labelPadding = '2.5mm';
    fontSize = '10px';
  } else if (is100x60) {
    labelWidth = '100mm';
    labelHeight = '60mm';
    labelPadding = '4mm';
    fontSize = '12px';
  } else if (is38x25) {
    labelWidth = '38mm';
    labelHeight = '25mm';
    labelPadding = '1.5mm';
    fontSize = '8px';
  } else if (is50x35) {
    labelWidth = '50mm';
    labelHeight = '35mm';
    labelPadding = '2mm';
    fontSize = '9px';
  } else if (isCustom && options.customWidthMm && options.customHeightMm) {
    labelWidth = `${options.customWidthMm}mm`;
    labelHeight = `${options.customHeightMm}mm`;
    labelPadding = options.customWidthMm < 40 ? '1.5mm' : '2.5mm';
    fontSize = options.customWidthMm < 40 ? '8px' : '9.5px';
  } else if (isSheet) {
    labelWidth = '66mm';
    labelHeight = '35mm';
    labelPadding = '2mm';
    fontSize = '9px';
  }

  // Expand all items based on their requested quantity
  const expandedList: FabricItem[] = [];
  items.forEach((it) => {
    const count = Math.max(1, Math.min(100, it.quantity || 1));
    for (let c = 0; c < count; c++) {
      expandedList.push(it.fabric);
    }
  });

  const cipherConfig = settings.barcodeCipher;
  const showCipher = options.showPriceCipher !== false && cipherConfig?.enabled !== false;
  const orgName =
    options.organizationName ||
    cipherConfig?.organizationNameInBarcode ||
    settings.businessName ||
    "";
  const enableOrgName =
    options.enableOrganizationName !== undefined
      ? options.enableOrganizationName
      : cipherConfig?.enableOrganizationName !== false;
  const enablePriceCode =
    options.enablePriceCode !== undefined
      ? options.enablePriceCode
      : cipherConfig?.enablePriceCode !== false;
  const enableProductName =
    options.enableProductName !== undefined
      ? options.enableProductName
      : cipherConfig?.enableProductName !== false;

  const columnsCount = options.columnsCount || (isZebra3 ? 3 : 1);

  // Render Zebra3 layout
  if (isZebra3) {
    // Group into rows of 3 labels
    const rows: FabricItem[][] = [];
    for (let i = 0; i < expandedList.length; i += 3) {
      rows.push(expandedList.slice(i, i + 3));
    }

    const rowsHtml = rows
      .map((rowItems) => {
        const labelsHtml = rowItems
          .map((fabric) => {
            const barcodeValue = fabric.barcode || fabric.code;
            const barcodeSvg = generateBarcodeSvg(barcodeValue, 120, 24, false);

            let cipherText = '';
            if (showCipher) {
              const targetPriceVal =
                cipherConfig?.targetPrice === 'retail_price'
                  ? fabric.retailPrice
                  : cipherConfig?.targetPrice === 'wholesale_price'
                  ? fabric.wholesalePrice || fabric.retailPrice * 0.85
                  : fabric.costPrice;
              cipherText = encodePriceToCipher(targetPriceVal, cipherConfig);
            }

            const formattedPrice = `${currency}${fabric.retailPrice.toLocaleString('en-IN', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`;

            // Element position resolvers
            const orgNamePos = options.orgNamePosition || settings.industrialBarcodeSettings?.orgNamePosition || 'left_vertical';
            const pricePos = options.pricePosition || settings.industrialBarcodeSettings?.pricePosition || 'top_large';
            const cipherPos = options.cipherPosition || settings.industrialBarcodeSettings?.cipherPosition || 'right_vertical';
            const namePos = options.namePosition || settings.industrialBarcodeSettings?.namePosition || 'bottom';
            const codePos = options.barcodeNumberPosition || settings.industrialBarcodeSettings?.humanTextPosition || 'below';

            // Top items
            let topElements = '';
            if (orgNamePos === 'top_header' && enableOrgName && orgName) {
              topElements += `<div style="text-align: center; font-size: ${bnameFontSize}mm; font-weight: 800; text-transform: uppercase; color: #000; letter-spacing: 0.4px; line-height: 1.1; margin-bottom: 0.2mm; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(orgName)}</div>`;
            }
            if (namePos === 'top' && enableProductName) {
              topElements += `<div style="text-align: center; font-size: ${nameFontSize}mm; font-weight: 700; line-height: 1.1; color: #000; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-bottom: 0.2mm;">${escapeHtml(fabric.name)}</div>`;
            }
            if (pricePos === 'top_large' && options.showPrice !== false) {
              topElements += `
                <div style="text-align: center; font-weight: 800; font-size: ${priceFontSize}mm; line-height: 1.1; color: #000; display: flex; align-items: center; justify-content: center; gap: 1.5mm;">
                  <span>${formattedPrice}</span>
                  ${cipherPos === 'top_badge' && enablePriceCode && cipherText ? `<span style="font-family: monospace; font-size: ${pcodeFontSize}mm; font-weight: 900; background: #000; color: #fff; padding: 0.1mm 1mm; border-radius: 0.4mm;">${escapeHtml(cipherText)}</span>` : ''}
                </div>
              `;
            }

            // Left side item
            let leftElement = '';
            if (orgNamePos === 'left_vertical' && enableOrgName && orgName) {
              leftElement = `<div style="writing-mode: vertical-rl; font-size: ${bnameFontSize}mm; font-weight: 700; text-transform: uppercase; letter-spacing: 0.3px; line-height: 1; height: 100%; display: flex; align-items: center; justify-content: center; color: #000; white-space: nowrap; user-select: none;">${escapeHtml(orgName)}</div>`;
            } else if (cipherPos === 'left_vertical' && enablePriceCode && cipherText) {
              leftElement = `<div style="writing-mode: vertical-rl; font-size: ${pcodeFontSize}mm; font-weight: 800; font-family: monospace; letter-spacing: 0.5px; line-height: 1; height: 100%; display: flex; align-items: center; justify-content: center; color: #000; white-space: nowrap;">${escapeHtml(cipherText)}</div>`;
            }

            // Center code
            let centerCodeAbove = '';
            let centerCodeBelow = '';
            if (codePos === 'above' && options.showBarcodeNumber !== false) {
              centerCodeAbove = `<div style="font-family: monospace; font-size: ${codeFontSize}mm; font-weight: 800; line-height: 1.1; text-align: center; color: #000; margin-bottom: 0.2mm; letter-spacing: 0.5px;">${escapeHtml(barcodeValue)}</div>`;
            }
            if (codePos === 'below' && options.showBarcodeNumber !== false) {
              if (cipherPos === 'beside_code' && enablePriceCode && cipherText) {
                centerCodeBelow = `<div style="display: flex; align-items: center; justify-content: center; gap: 1.2mm; margin-top: 0.2mm;"><span style="font-family: monospace; font-size: ${codeFontSize}mm; font-weight: 800; color: #000;">${escapeHtml(barcodeValue)}</span><span style="font-family: monospace; font-size: ${pcodeFontSize}mm; font-weight: 900; background: #000; color: #fff; padding: 0.1mm 0.8mm; border-radius: 0.4mm;">${escapeHtml(cipherText)}</span></div>`;
              } else {
                centerCodeBelow = `<div style="font-family: monospace; font-size: ${codeFontSize}mm; font-weight: 800; line-height: 1.1; text-align: center; color: #000; margin-top: 0.2mm; letter-spacing: 0.5px;">${escapeHtml(barcodeValue)}</div>`;
              }
            }

            // Right side item
            let rightElement = '';
            if (cipherPos === 'right_vertical' && enablePriceCode && cipherText) {
              rightElement = `<div style="writing-mode: vertical-rl; font-size: ${pcodeFontSize}mm; font-weight: 800; font-family: monospace; letter-spacing: 0.5px; line-height: 1; height: 100%; display: flex; align-items: center; justify-content: center; color: #000; white-space: nowrap;">${escapeHtml(cipherText)}</div>`;
            } else if (orgNamePos === 'right_vertical' && enableOrgName && orgName) {
              rightElement = `<div style="writing-mode: vertical-rl; font-size: ${bnameFontSize}mm; font-weight: 700; text-transform: uppercase; letter-spacing: 0.3px; line-height: 1; height: 100%; display: flex; align-items: center; justify-content: center; color: #000; white-space: nowrap; user-select: none;">${escapeHtml(orgName)}</div>`;
            } else if (pricePos === 'right_vertical' && options.showPrice !== false) {
              rightElement = `<div style="writing-mode: vertical-rl; font-size: ${priceFontSize}mm; font-weight: 800; line-height: 1; height: 100%; display: flex; align-items: center; justify-content: center; color: #000; white-space: nowrap;">${formattedPrice}</div>`;
            }

            // Bottom items
            let bottomElements = '';
            if (namePos === 'bottom' && enableProductName) {
              bottomElements += `<div style="text-align: center; font-size: ${nameFontSize}mm; font-weight: 700; line-height: 1.1; color: #000; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">${escapeHtml(fabric.name)}</div>`;
            }
            if (pricePos === 'bottom_row' || cipherPos === 'bottom' || orgNamePos === 'bottom') {
              bottomElements += `
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 1mm; margin-top: 0.2mm;">
                  ${orgNamePos === 'bottom' && enableOrgName ? `<span style="font-size: ${bnameFontSize}mm; font-weight: 700; text-transform: uppercase;">${escapeHtml(orgName)}</span>` : '<span></span>'}
                  ${cipherPos === 'bottom' && enablePriceCode && cipherText ? `<span style="font-family: monospace; font-size: ${pcodeFontSize}mm; font-weight: 900; background: #000; color: #fff; padding: 0.2mm 0.8mm; border-radius: 0.4mm;">${escapeHtml(cipherText)}</span>` : ''}
                  ${pricePos === 'bottom_row' && options.showPrice !== false ? `<span style="font-weight: 800; font-size: ${priceFontSize}mm; color: #000;">${formattedPrice}</span>` : ''}
                </div>
              `;
            }

            const colWidth = columnsCount === 3 ? 'calc((100% - 4mm) / 3)' : columnsCount === 2 ? 'calc((100% - 2mm) / 2)' : '100%';

            return `
              <div class="zebra3-label" style="width: ${colWidth}; height: 100%; box-sizing: border-box; border: 0.5px solid #888; padding: ${paddingMm}mm; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; background: #fff;">
                ${topElements}

                <!-- MIDDLE ROW -->
                <div style="display: flex; align-items: center; justify-content: space-between; width: 100%; flex: 1; margin: 0.3mm 0; overflow: hidden;">
                  ${leftElement}

                  <!-- CENTER: BARCODE & CODE -->
                  <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; flex: 1; min-width: 0; padding: 0 1mm; height: 100%;">
                    ${centerCodeAbove}
                    <div style="height: ${barcodeHeightMm}mm; width: 100%; display: flex; align-items: center; justify-content: center; overflow: hidden;">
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
          <div class="zebra3-page-row" style="width: ${pageWidthMm}mm; height: ${pageHeightMm}mm; display: flex; gap: 2mm; box-sizing: border-box; page-break-after: always; break-after: page; margin-bottom: 2mm;">
            ${labelsHtml}
          </div>
        `;
      })
      .join('');

    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Zebra3 Barcode Labels - ${expandedList.length} tags</title>
          <style>
            @page {
              size: ${pageWidthMm}mm ${pageHeightMm}mm;
              margin: 0mm;
            }
            * {
              box-sizing: border-box;
              margin: 0;
              padding: 0;
            }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
              background: #fff;
              color: #000;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .zebra3-container {
              display: flex;
              flex-direction: column;
            }
            @media print {
              body {
                background: none;
              }
              .no-print {
                display: none !important;
              }
              .zebra3-page-row {
                margin-bottom: 0 !important;
              }
            }
          </style>
        </head>
        <body>
          <div class="zebra3-container">
            ${rowsHtml}
          </div>
        </body>
      </html>
    `;
  }

  const labelCardsHtml = expandedList
    .map((fabric) => {
      const barcodeValue = fabric.barcode || fabric.code;
      const barcodeSvg = generateBarcodeSvg(
        barcodeValue,
        is100x60 ? 260 : is60x40 ? 190 : is38x25 ? 130 : 160,
        is100x60 ? 55 : is60x40 ? 38 : is38x25 ? 24 : 28
      );

      // Calculate secret price cipher
      let cipherText = '';
      if (showCipher) {
        const targetPriceVal =
          cipherConfig?.targetPrice === 'retail_price'
            ? fabric.retailPrice
            : cipherConfig?.targetPrice === 'wholesale_price'
            ? (fabric.wholesalePrice || fabric.retailPrice * 0.85)
            : fabric.costPrice;
        cipherText = encodePriceToCipher(targetPriceVal, cipherConfig);
      }

      return `
        <div class="barcode-label">
          ${
            options.showStoreName
              ? `<div class="store-header truncate">${escapeHtml(cipherConfig?.organizationNameInBarcode || settings.businessName || '')}</div>`
              : ''
          }
          <div class="fabric-title truncate">${escapeHtml(fabric.name)}</div>
          
          <div class="barcode-wrapper">
            ${barcodeSvg}
          </div>

          <div class="meta-row">
            <span class="code-badge">[${escapeHtml(fabric.code)}]</span>
            ${options.showCategory ? `<span class="cat-badge">${escapeHtml(fabric.category)}</span>` : ''}
            ${options.showWidth && fabric.widthInches ? `<span>${fabric.widthInches}" W</span>` : ''}
            ${cipherText ? `<span class="cipher-badge" title="Cost Code Cipher">${escapeHtml(cipherText)}</span>` : ''}
          </div>
          ${
            options.showMfdExp && (fabric.mfdDate || fabric.expiryDate)
              ? `<div class="meta-row" style="font-size: 72%; font-family: monospace; color: #111; margin-top: 0.5px;">${
                  fabric.mfdDate ? `<span>MFD:${escapeHtml(fabric.mfdDate)}</span>` : '<span></span>'
                }${fabric.expiryDate ? `<span style="font-weight: 800;">EXP:${escapeHtml(fabric.expiryDate)}</span>` : ''}</div>`
              : ''
          }

          <div class="bottom-row">
            ${
              options.showRollBatch
                ? `<span class="roll-info">Roll: ${escapeHtml(fabric.rollId || 'STD')} • ${escapeHtml(fabric.batchNumber || 'B-01')}</span>`
                : options.showColor
                ? `<span class="roll-info">${escapeHtml(fabric.color || '')}</span>`
                : '<span></span>'
            }
            <div class="price-side">
              ${
                ((fabric.discountValue !== undefined && fabric.discountValue > 0) || Boolean(fabric.isOfferItem && fabric.offerDiscountPercent))
                  ? `<span class="disc-pill" style="display: inline-block; background: #111; color: #fff; font-size: 75%; font-weight: 800; padding: 0.5px 3px; border-radius: 2px; margin-right: 2px;">${
                      fabric.discountType === 'fixed'
                        ? `-${currency}${fabric.discountValue?.toFixed(2)}`
                        : `-${fabric.discountValue || fabric.offerDiscountPercent}%`
                    }</span>`
                  : ''
              }
              ${
                options.showPrice
                  ? `<span class="price-tag">${currency}${fabric.retailPrice.toFixed(2)}/${fabric.unit || 'm'}</span>`
                  : ''
              }
              ${
                !options.showPrice && cipherText
                  ? `<span class="cipher-tag">${escapeHtml(cipherText)}</span>`
                  : ''
              }
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  const borderStyleClass =
    options.borderStyle === 'solid_hairline'
      ? 'border: 0.5px solid #888;'
      : options.borderStyle === 'dashed'
      ? 'border: 1px dashed #aaa;'
      : isSheet
      ? 'border: 1px dashed #ccc;'
      : 'border: none;';

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>Barcode Labels - ${expandedList.length} tags</title>
        <style>
          @page {
            size: ${isSheet ? 'A4 portrait' : `${labelWidth} ${labelHeight}`};
            margin: ${isSheet ? '8mm' : '0mm'};
          }
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
          }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            background: #fff;
            color: #000;
            font-size: ${fontSize};
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .labels-container {
            display: flex;
            flex-wrap: wrap;
            gap: ${isSheet ? '2.5mm' : columnsCount > 1 ? '2mm' : '0'};
            justify-content: ${isSheet ? 'center' : 'flex-start'};
            align-content: flex-start;
          }
          .barcode-label {
            width: ${labelWidth};
            height: ${labelHeight};
            padding: ${labelPadding};
            background: #fff;
            ${borderStyleClass}
            page-break-inside: avoid;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            overflow: hidden;
          }
          .store-header {
            font-size: 80%;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            color: #222;
            text-align: center;
            line-height: 1.1;
          }
          .fabric-title {
            font-size: 95%;
            font-weight: 700;
            line-height: 1.15;
            color: #000;
            text-align: center;
            margin-top: 1px;
          }
          .barcode-wrapper {
            margin: 1px 0;
            text-align: center;
          }
          .meta-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 80%;
            color: #222;
            font-weight: 600;
            line-height: 1.2;
            gap: 2px;
          }
          .code-badge {
            font-family: monospace;
            font-weight: bold;
          }
          .cipher-badge {
            font-family: monospace;
            font-weight: 900;
            letter-spacing: 0.6px;
            background: #000;
            color: #fff;
            padding: 0.5px 3.5px;
            border-radius: 2px;
            font-size: 82%;
            display: inline-block;
          }
          .bottom-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-top: 1px solid #111;
            padding-top: 2px;
            margin-top: 1px;
            font-size: 85%;
          }
          .price-side {
            display: flex;
            align-items: center;
            gap: 4px;
          }
          .roll-info {
            font-size: 80%;
            color: #444;
            font-family: monospace;
          }
          .price-tag {
            font-weight: 800;
            font-size: 110%;
            color: #000;
          }
          .cipher-tag {
            font-family: monospace;
            font-weight: 800;
            font-size: 95%;
            background: #000;
            color: #fff;
            padding: 1px 4px;
            border-radius: 2px;
          }
          .truncate {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          @media print {
            body {
              background: none;
            }
            .no-print {
              display: none !important;
            }
            .barcode-label {
              ${options.borderStyle === 'dashed' ? 'border: 1px dashed #aaa;' : 'border: none;'}
            }
          }
        </style>
      </head>
      <body>
        <div class="labels-container">
          ${labelCardsHtml}
        </div>
      </body>
    </html>
  `;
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

/**
 * Generates raw Zebra ZPL II programming command script for industrial direct printing
 */
export function generateZplScript(
  items: BarcodePrintItem[],
  settings: StoreSettings,
  options: BarcodePrintOptions
): string {
  const currency = getCurrencySymbol(settings);
  let zpl = '^XA\n^PW400\n^LL200\n^LH0,0\n';

  items.forEach(({ fabric, quantity }) => {
    const barcodeVal = fabric.barcode || fabric.code;
    const cipherVal = encodePriceToCipher(fabric.costPrice, settings.barcodeCipher);

    zpl += `
^FO20,15^A0N,20,20^FD${escapeZpl(settings.barcodeCipher?.organizationNameInBarcode || settings.businessName || '')}^FS
^FO20,38^A0N,24,24^FD${escapeZpl(fabric.name)}^FS
^FO20,68^BY2,2,40^BCN,40,Y,N,N^FD${escapeZpl(barcodeVal)}^FS
^FO20,150^A0N,18,18^FD[${escapeZpl(fabric.code)}] ${fabric.widthInches ? `${fabric.widthInches}"W` : ''}^FS
${cipherVal ? `^FO240,150^A0N,18,18^FD${escapeZpl(cipherVal)}^FS` : ''}
^FO20,175^A0N,20,20^FDRoll:${escapeZpl(fabric.rollId || 'STD')}^FS
^FO220,172^A0N,24,24^FD${currency}${fabric.retailPrice.toFixed(2)}^FS
^PQ${quantity},0,1,Y
`;
  });

  zpl += '^XZ';
  return zpl;
}

/**
 * Generates raw TSC TSPL/TSPL2 programming commands for TSC printers
 */
export function generateTsplScript(
  items: BarcodePrintItem[],
  settings: StoreSettings,
  options: BarcodePrintOptions
): string {
  const currency = getCurrencySymbol(settings);
  let tspl = 'SIZE 50 mm, 25 mm\nGAP 2 mm, 0 mm\nDIRECTION 1\nCLS\n';

  items.forEach(({ fabric, quantity }) => {
    const barcodeVal = fabric.barcode || fabric.code;
    const cipherVal = encodePriceToCipher(fabric.costPrice, settings.barcodeCipher);

    tspl += `
TEXT 200,15,"0",0,1,1,"${escapeZpl(settings.barcodeCipher?.organizationNameInBarcode || settings.businessName || '')}"
TEXT 200,38,"0",0,1,1,"${escapeZpl(fabric.name)}"
BARCODE 50,68,"128",40,1,0,2,2,"${escapeZpl(barcodeVal)}"
TEXT 30,150,"0",0,1,1,"[${escapeZpl(fabric.code)}] ${cipherVal}"
TEXT 30,175,"0",0,1,1,"Roll: ${escapeZpl(fabric.rollId || 'STD')}  ${currency}${fabric.retailPrice.toFixed(2)}"
PRINT ${quantity},1
`;
  });

  return tspl;
}

function escapeZpl(str: string): string {
  return (str || '').replace(/[\^~]/g, '');
}
