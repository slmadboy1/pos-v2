import { Location, FabricItem, Supplier, UnitOfMeasure } from '../types';
import { sanitizeCsvField } from './securityUtils';

/**
 * Robust CSV Line Parser
 * Handles commas inside quoted strings, escaped quotes, and CRLF/LF newlines.
 */
export function parseCsvText(csvText: string): { headers: string[]; rows: Record<string, string>[] } {
  // Strip UTF-8 Byte Order Mark if present
  let clean = csvText.replace(/^\uFEFF/, '').trim();
  if (!clean) return { headers: [], rows: [] };

  const lines: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const char = clean[i];
    const nextChar = clean[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        currentField += '"';
        i++; // skip next quote
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentField += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        currentRow.push(currentField.trim());
        currentField = '';
      } else if (char === '\r') {
        // Skip carriage return, handled with \n
      } else if (char === '\n') {
        currentRow.push(currentField.trim());
        if (currentRow.some((field) => field.length > 0)) {
          lines.push(currentRow);
        }
        currentRow = [];
        currentField = '';
      } else {
        currentField += char;
      }
    }
  }

  // Push last field and row if any
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((field) => field.length > 0)) {
      lines.push(currentRow);
    }
  }

  if (lines.length === 0) return { headers: [], rows: [] };

  const rawHeaders = lines[0].map((h) => h.trim());
  const dataLines = lines.slice(1);

  const rows: Record<string, string>[] = [];
  for (const line of dataLines) {
    const rowObj: Record<string, string> = {};
    rawHeaders.forEach((header, idx) => {
      // If header is empty, skip to prevent empty header pollution
      if (!header) return;
      const fieldVal = line[idx] !== undefined ? line[idx].trim() : '';
      rowObj[header] = fieldVal;
    });
    rows.push(rowObj);
  }

  const validHeaders = rawHeaders.filter((h) => h.length > 0);
  return { headers: validHeaders, rows };
}

/**
 * Normalizes header string to clean alphanumeric for fuzzy matching
 */
export function normalizeHeader(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Downloads a generated CSV string as a file in the browser
 */
export function downloadCsvFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Generates Product CSV Template with real-world sample rows
 */
export function generateProductsCsvTemplate(locations: Location[], suppliers: Supplier[]): string {
  const locHeaders = locations.map((loc) => `Stock_${loc.code.replace(/[^a-zA-Z0-9]/g, '')}`).join(',');

  const headers = [
    'Name',
    'Barcode',
    'Code',
    'ProductType',
    'Category',
    'Weave',
    'Color',
    'ColorHex',
    'WidthInches',
    'GSM',
    'Unit',
    'CostPrice',
    'RetailPrice',
    'WholesalePrice',
    'TaxRatePercent',
    'HSNCode',
    'DiscountType',
    'DiscountValue',
    'SourceType',
    'SupplierName',
    'PurchaseBillRef',
    'PaymentStatus',
    'PaymentMethod',
    locHeaders,
    'LoomNumber',
    'Notes',
    'SameBarcodeMultiPrice',
    'BarcodePriceVariants',
  ].join(',');

  const sampleSup1 = suppliers[0]?.name || 'Highland Silk Mills';
  const sampleSup2 = suppliers[1]?.name || 'Royal Silk & Brocade Weavers';

  // Sample row 1: Continuous Cut Fabric (Yards) with 10% Auto-Discount
  const row1Locs = locations.map((_, i) => (i === 0 ? '45.0' : '0')).join(',');
  const row1 = [
    '"Imperial Mulberry Bridal Silk"',
    'BAR-90481',
    'KANJ-GLD-88',
    'yards',
    'Silk',
    'Jacquard',
    '"Royal Crimson Gold"',
    '#990022',
    '48',
    '180',
    'yards',
    '52.00',
    '115.00',
    '85.00',
    '12',
    '5007',
    'percentage',
    '10',
    'supplier',
    `"${sampleSup1}"`,
    'PB-2026-904',
    'credit',
    'bank_transfer',
    row1Locs,
    '',
    '"High density gold brocade for bridal trousseau - sold by yards"',
    'TRUE',
    '"Standard:115.00;Clearance:95.00;Wholesale:85.00"',
  ].join(',');

  // Sample row 2: Ready-Made Garment / Piece (Pieces) with Fixed Discount
  const row2Locs = locations.map((_, i) => (i === 1 ? '25.0' : i === 2 ? '15.0' : '0')).join(',');
  const row2 = [
    '"Royal Heritage Embroidered Sherwani"',
    'BAR-90482',
    'SHER-RYL-02',
    'ready_made',
    'Brocade',
    'Jacquard',
    '"Antique Gold & Ivory"',
    '#dfd3c3',
    '0',
    '240',
    'pieces',
    '85.00',
    '220.00',
    '150.00',
    '12',
    '6203',
    'fixed',
    '15.00',
    'supplier',
    `"${sampleSup2}"`,
    'PB-2026-905',
    'paid',
    'bank_transfer',
    row2Locs,
    '',
    '"Ready-to-wear tailored royal designer piece sold per unit"',
    'FALSE',
    '',
  ].join(',');

  // Sample row 3: In-House Mill Production Fabric (Yards)
  const row3Locs = locations.map((_, i) => (i === 2 ? '150.0' : '0')).join(',');
  const row3 = [
    '"Pure Belgian Linen Shirting"',
    'BAR-90483',
    'LIN-WHT-09',
    'yards',
    'Linen',
    'Plain',
    '"Natural Ecru White"',
    '#f5f5f0',
    '58',
    '165',
    'yards',
    '18.00',
    '42.00',
    '29.00',
    '5',
    '5309',
    '',
    '0',
    'own_production',
    '',
    '',
    '',
    '',
    row3Locs,
    'L-08',
    '"Produced at own powerloom cluster batch B-402"',
    'FALSE',
    '',
  ].join(',');

  return `${headers}\n${row1}\n${row2}\n${row3}`;
}

/**
 * Generates Full Product Catalog CSV Export including barcode automatic discounts
 */
export function generateProductsCsvExport(fabrics: FabricItem[], locations: Location[], suppliers: Supplier[]): string {
  const locHeaders = locations.map((loc) => `Stock_${loc.code.replace(/[^a-zA-Z0-9]/g, '')}`).join(',');

  const headers = [
    'Name',
    'Barcode',
    'Code',
    'ProductType',
    'Category',
    'Weave',
    'Color',
    'ColorHex',
    'WidthInches',
    'GSM',
    'Unit',
    'CostPrice',
    'RetailPrice',
    'WholesalePrice',
    'TaxRatePercent',
    'HSNCode',
    'DiscountType',
    'DiscountValue',
    'SourceType',
    'SupplierName',
    'PurchaseBillRef',
    'PaymentStatus',
    'PaymentMethod',
    locHeaders,
    'LoomNumber',
    'Notes',
    'SameBarcodeMultiPrice',
    'BarcodePriceVariants',
  ].join(',');

  const escapeCsv = (val: string | number | undefined): string => {
    if (val === undefined || val === null) return '""';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return `"${str}"`;
  };

  const rows = fabrics.map((f) => {
    const locStocks = locations.map((loc) => (f.stockByLocation[loc.id] || 0).toFixed(1)).join(',');
    const discType = f.discountType || (f.isOfferItem && f.offerDiscountPercent ? 'percentage' : '');
    const discVal = f.discountValue !== undefined ? f.discountValue : (f.offerDiscountPercent || 0);

    return [
      sanitizeCsvField(f.name),
      sanitizeCsvField(f.barcode),
      sanitizeCsvField(f.code),
      sanitizeCsvField(f.productType || (f.unit === 'pieces' ? 'ready_made' : 'yards')),
      sanitizeCsvField(f.category),
      sanitizeCsvField(f.weave),
      sanitizeCsvField(f.color),
      sanitizeCsvField(f.colorHex),
      f.widthInches,
      f.gsm,
      sanitizeCsvField(f.unit),
      Number(f.costPrice || 0).toFixed(2),
      Number(f.retailPrice || 0).toFixed(2),
      Number(f.wholesalePrice || 0).toFixed(2),
      f.taxRatePercent,
      sanitizeCsvField(f.hsnCode),
      sanitizeCsvField(discType),
      discVal,
      sanitizeCsvField(f.sourceType || 'supplier'),
      sanitizeCsvField(f.supplierName || ''),
      sanitizeCsvField(f.purchaseBillRef || ''),
      'paid',
      'bank_transfer',
      locStocks,
      sanitizeCsvField(f.loomNumber || ''),
      sanitizeCsvField(f.description || ''),
      f.allowSameBarcodeMultiPrice ? 'TRUE' : 'FALSE',
      sanitizeCsvField(
        (f.barcodePriceVariants || [])
          .map((v) => `${v.label}:${v.retailPrice}`)
          .join(';')
      ),
    ].join(',');
  });

  return `${headers}\n${rows.join('\n')}`;
}

/**
 * Generates Stock Transfer CSV Template with real-world sample rows
 */
export function generateTransfersCsvTemplate(locations: Location[], fabrics: FabricItem[]): string {
  const headers = [
    'TransferNumber',
    'FromLocation',
    'ToLocation',
    'FabricCodeOrRollId',
    'QuantityMeters',
    'Status',
    'TransferredBy',
    'Notes',
  ].join(',');

  const locFrom = locations[2] ? locations[2].code : locations[0].code;
  const locTo = locations[0].code;
  const locAlt = locations[1] ? locations[1].code : locations[0].code;

  const sampleFab1 = fabrics[0]?.code || 'MUL-SILK-01';
  const sampleFab2 = fabrics[1]?.code || 'BAN-BROC-02';

  const row1 = [
    'TRF-2026-101',
    `"${locFrom}"`,
    `"${locTo}"`,
    `"${sampleFab1}"`,
    '35.0',
    'in_transit',
    '"Warehouse Dispatcher"',
    '"Weekly stock replenishment for showroom bridal section"',
  ].join(',');

  const row2 = [
    'TRF-2026-101',
    `"${locFrom}"`,
    `"${locTo}"`,
    `"${sampleFab2}"`,
    '25.0',
    'in_transit',
    '"Warehouse Dispatcher"',
    '"Bridal brocade matching rolls"',
  ].join(',');

  const row3 = [
    'TRF-2026-102',
    `"${locTo}"`,
    `"${locAlt}"`,
    `"${sampleFab1}"`,
    '10.0',
    'received',
    '"Store Manager Lucas"',
    '"Urgent customer sample transfer"',
  ].join(',');

  return `${headers}\n${row1}\n${row2}\n${row3}`;
}
