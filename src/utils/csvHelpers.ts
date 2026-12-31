import { Location, FabricItem, Supplier, UnitOfMeasure } from '../types';
import { sanitizeCsvField } from './securityUtils';
import { serializeColorSizeVariantPriceOptions } from './productInventoryUtils';
import { extractCleanBranchCode } from './invoiceNumberUtils';

export interface CsvColumnSpec {
  key: string;
  group: 'identification' | 'pricing' | 'stock' | 'sourcing' | 'notes_variants';
  required?: boolean;
  isEssential?: boolean;
  description: string;
  aliases?: string[];
  example?: string;
  isDynamicLocation?: boolean;
  locationName?: string;
  locationCode?: string;
  receiptShortCode?: string;
}

/**
 * Returns the clean uppercase short name used on branch receipts/invoices
 * (e.g. "MFS" for "MFS-01" / "MFS-INV-", or custom branch code/prefix set by the user).
 * Automatically disambiguates if multiple system locations resolve to the same prefix.
 */
export function getLocationReceiptShortCode(loc: Location, allLocations: Location[] = []): string {
  const baseShort = extractCleanBranchCode(loc);

  // Check if any other system location resolves to the exact same baseShort
  if (allLocations.length > 1) {
    const colliding = allLocations.filter((other) => extractCleanBranchCode(other) === baseShort);
    if (colliding.length > 1) {
      const fullClean = (loc.code || loc.name || loc.id)
        .replace(/[^A-Za-z0-9]/g, '')
        .toUpperCase();
      if (fullClean && fullClean !== baseShort) {
        return fullClean;
      }
      const idx = colliding.findIndex((c) => c.id === loc.id);
      return idx > 0 ? `${baseShort}${idx + 1}` : baseShort;
    }
  }

  return baseShort;
}

/**
 * Returns the exact CSV stock column header for a system location (e.g. "Stock_MFS").
 */
export function getLocationStockCsvHeader(loc: Location, allLocations: Location[] = []): string {
  return `Stock_${getLocationReceiptShortCode(loc, allLocations)}`;
}

/**
 * Single source of truth for all Bulk Product CSV column headers, order,
 * guide documentation, templates, and exports.
 * Guarantees 100% 1-to-1 parity between the CSV file headers and the CSV Heading Guide.
 */
export function getProductCsvColumnSpecs(locations: Location[]): CsvColumnSpec[] {
  const effectiveLocations: Location[] =
    locations.length > 0
      ? locations
      : [
          {
            id: 'loc_main',
            name: 'Main Branch',
            code: 'MAIN',
            type: 'showroom',
            address: '',
            phone: '',
            taxNumber: '',
          },
        ];

  const identificationCols: CsvColumnSpec[] = [
    {
      key: 'Name',
      group: 'identification',
      required: true,
      isEssential: true,
      description: 'Required fabric or garment name',
      aliases: ['FabricName', 'ProductName', 'ItemName', 'Title'],
      example: 'Sample Item',
    },
    {
      key: 'Barcode',
      group: 'identification',
      isEssential: true,
      description: 'Required scanner barcode (shared across products in same group)',
      aliases: ['UPC', 'Bar_Code', 'EAN'],
      example: '100000000001',
    },
    {
      key: 'Code',
      group: 'identification',
      description: 'Internal SKU / design code (defaults to Barcode if omitted)',
      aliases: ['SKU', 'ItemCode', 'ProductCode'],
      example: 'ITEM-001',
    },
    {
      key: 'ProductType',
      group: 'identification',
      description: 'yards (cut meterage fabric) or ready_made (stitched garments/pieces)',
      aliases: ['Classification', 'Type', 'ItemType', 'ProdType'],
      example: 'yards',
    },
    {
      key: 'Category',
      group: 'identification',
      description: 'Product category',
      aliases: ['FabricType'],
      example: 'Sample Category',
    },
    {
      key: 'Weave',
      group: 'identification',
      description: 'Weave or construction structure',
      aliases: ['WeaveType', 'Structure'],
      example: 'Standard',
    },
    {
      key: 'Color',
      group: 'identification',
      description: 'Color / shade name',
      aliases: ['Shade', 'Colour'],
      example: 'Sample Color',
    },
    {
      key: 'ColorHex',
      group: 'identification',
      description: 'Optional hex color code for swatch display',
      aliases: ['Hex'],
      example: '#990022',
    },
    {
      key: 'Size',
      group: 'identification',
      description: 'Primary size label (e.g. M, L, XL, 42, Free Size)',
      aliases: ['GarmentSize', 'Dimensions'],
      example: 'L',
    },
    {
      key: 'WidthInches',
      group: 'identification',
      description: 'Fabric width in inches (0 for ready-made garments)',
      aliases: ['Width', 'WidthIn'],
      example: '48',
    },
    {
      key: 'GSM',
      group: 'identification',
      description: 'Fabric weight in grams per square meter',
      aliases: ['Weight'],
      example: '180',
    },
    {
      key: 'RollId',
      group: 'identification',
      description: 'Roll / bolt identifier (defaults to ROL-<Code> if omitted)',
      aliases: ['Roll', 'BoltId', 'RollNo'],
      example: 'ROL-90481',
    },
    {
      key: 'BatchNumber',
      group: 'identification',
      description: 'Production batch number',
      aliases: ['Batch', 'BatchNo'],
      example: 'B-2026-01',
    },
    {
      key: 'DyeLotNumber',
      group: 'identification',
      description: 'Dye lot / shade batch ID for color matching across bolts',
      aliases: ['DyeLot', 'LotNumber', 'ShadeBatch'],
      example: 'DL-CR-08',
    },
    {
      key: 'Unit',
      group: 'identification',
      description: 'Unit of measure: yards, meters, pieces, or rolls',
      aliases: ['UOM'],
      example: 'yards',
    },
    {
      key: 'MfdDate',
      group: 'identification',
      description: 'Optional Manufacture Date (YYYY-MM-DD, e.g. for diapers or personal care packs)',
      aliases: ['MFD', 'ManufactureDate', 'ManufacturingDate', 'MfgDate'],
      example: '2026-01-15',
    },
    {
      key: 'ExpiryDate',
      group: 'identification',
      description: 'Optional Expiry / Best-Before Date (YYYY-MM-DD, triggers expiry alerts & POS checks)',
      aliases: ['EXP', 'ExpDate', 'ExpirationDate', 'BestBefore'],
      example: '2027-01-15',
    },
  ];

  const pricingCols: CsvColumnSpec[] = [
    {
      key: 'CostPrice',
      group: 'pricing',
      isEssential: true,
      description: 'Required supplier purchase / landed cost rate per unit',
      aliases: ['Cost', 'PurchasePrice', 'BuyPrice', 'CP', 'PurchaseRate', 'UnitCost'],
      example: '52.00',
    },
    {
      key: 'RetailPrice',
      group: 'pricing',
      isEssential: true,
      description: 'Required customer selling price at POS checkout',
      aliases: ['SalesPrice', 'SalePrice', 'SellingPrice', 'Price', 'Rate', 'MRP', 'SP'],
      example: '115.00',
    },
    {
      key: 'WholesalePrice',
      group: 'pricing',
      description: 'Bulk B2B wholesale price per unit',
      aliases: ['Wholesale', 'WSPrice', 'BulkPrice'],
      example: '85.00',
    },
    {
      key: 'MinWholesaleQty',
      group: 'pricing',
      description: 'Minimum quantity required to activate wholesale tier (defaults to 30)',
      aliases: ['MOQ', 'MinWholesale', 'WholesaleMinQty'],
      example: '30',
    },
    {
      key: 'TaxRatePercent',
      group: 'pricing',
      description: 'GST / VAT tax rate percentage (e.g. 0, 5, 12, 18)',
      aliases: ['TaxRate', 'GST', 'Tax'],
      example: '12',
    },
    {
      key: 'HSNCode',
      group: 'pricing',
      description: 'Harmonized textile tax classification code',
      aliases: ['HSN', 'HS'],
      example: '5007',
    },
    {
      key: 'DiscountType',
      group: 'pricing',
      description: 'Auto POS barcode discount mode: percentage or fixed',
      aliases: ['DiscType', 'PromoType'],
      example: 'percentage',
    },
    {
      key: 'DiscountValue',
      group: 'pricing',
      description: 'Auto discount amount (e.g. 10 for 10% or 15.00 fixed)',
      aliases: ['Discount', 'Disc', 'DiscountAmount', 'DiscountPercent'],
      example: '10',
    },
  ];

  const stockCols: CsvColumnSpec[] = [
    {
      key: 'Quantity',
      group: 'stock',
      description: 'Total opening quantity (used for primary branch if branch Stock_<CODE> columns are empty/omitted)',
      aliases: ['TotalQuantity', 'Qty', 'TotalQty', 'Stock', 'Meters', 'InitialStock', 'TotalStock'],
      example: '45.0',
    },
    {
      key: 'MinStockAlert',
      group: 'stock',
      description: 'Low-stock warning threshold per branch/product',
      aliases: ['MinStock', 'ReorderLevel', 'MinAlert'],
      example: '10',
    },
    ...effectiveLocations.map((loc): CsvColumnSpec => {
      const shortCode = getLocationReceiptShortCode(loc, effectiveLocations);
      return {
        key: `Stock_${shortCode}`,
        group: 'stock',
        isEssential: true,
        description: `Opening stock for "${loc.name}" (Branch Code: ${loc.code || loc.id} → ${shortCode})`,
        aliases: [shortCode, `Stock_${loc.code}`, loc.code, loc.name],
        example: '45.0',
        isDynamicLocation: true,
        locationName: loc.name,
        locationCode: loc.code,
        receiptShortCode: shortCode,
      };
    }),
  ];

  const sourcingCols: CsvColumnSpec[] = [
    {
      key: 'SourceType',
      group: 'sourcing',
      isEssential: true,
      description: 'Required sourcing origin: supplier (vendor invoice) or own_production (in-house mill)',
      aliases: ['Source', 'Origin'],
      example: 'supplier',
    },
    {
      key: 'SupplierName',
      group: 'sourcing',
      description: 'Vendor / mill name (auto-registers vendor if enabled; recommended when SourceType=supplier)',
      aliases: ['Supplier', 'Mill', 'Vendor', 'Party'],
      example: 'Sample Supplier',
    },
    {
      key: 'PurchaseBillRef',
      group: 'sourcing',
      description: 'Supplier bill / challan invoice number',
      aliases: ['BillRef', 'BillNo', 'InvoiceNo'],
      example: 'PB-2026-904',
    },
    {
      key: 'PaymentStatus',
      group: 'sourcing',
      isEssential: true,
      description: 'Required settlement status: credit (Vendor Payable) or paid (settled immediately)',
      aliases: ['Payment', 'BillStatus'],
      example: 'credit',
    },
    {
      key: 'PaymentMethod',
      group: 'sourcing',
      description: 'Settlement mode when Paid: cash, bank_transfer, or cheque',
      aliases: ['PayMethod', 'Method', 'Mode'],
      example: 'bank_transfer',
    },
    {
      key: 'LoomNumber',
      group: 'sourcing',
      description: 'Optional weaving loom tag for own_production batches',
      aliases: ['Loom', 'LoomNo'],
      example: 'L-08',
    },
  ];

  const notesVariantCols: CsvColumnSpec[] = [
    {
      key: 'Notes',
      group: 'notes_variants',
      description: 'Product description or internal remarks',
      aliases: ['Description', 'Remarks', 'Comment'],
      example: 'Bridal brocade collection',
    },
    {
      key: 'SameBarcodeMultiPrice',
      group: 'notes_variants',
      description: 'TRUE or FALSE — prompt cashier to choose variant price on barcode scan',
      aliases: ['MultiPrice', 'AllowSameBarcode'],
      example: 'TRUE',
    },
    {
      key: 'BarcodePriceVariants',
      group: 'notes_variants',
      description: 'Semicolon-separated Label:Price pairs (Label1:115.00;Label2:95.00)',
      aliases: ['PriceVariants', 'Variants'],
      example: 'Standard:115.00;Clearance:95.00;Wholesale:85.00',
    },
    {
      key: 'MultiVariantEnabled',
      group: 'notes_variants',
      description: 'TRUE or FALSE — enable multiple Color & Size variants on this single barcode',
      aliases: ['AllowSingleBarcodeMultiVariant', 'MultiVariant', 'HasVariants'],
      example: 'TRUE',
    },
    {
      key: 'ColorSizeVariants',
      group: 'notes_variants',
      description: 'Semicolon-separated Color|Hex|Size|SKU|RetailPrice|CostPrice:Stock entries',
      aliases: ['VariantDetails', 'VariantsList', 'ColorSizes'],
      example: 'Navy Blue|#1E3A8A|M|SH-NV-M|220.00|85.00:12;Navy Blue|#1E3A8A|L|SH-NV-L|220.00|85.00:15',
    },
  ];

  return [
    ...identificationCols,
    ...pricingCols,
    ...stockCols,
    ...sourcingCols,
    ...notesVariantCols,
  ];
}

/**
 * Returns the exact Essentials-Only CSV required headers:
 * Name, Barcode, all system branch Stock_<CODE> headers, CostPrice, RetailPrice, SourceType, PaymentStatus.
 */
export function getEssentialCsvColumnKeys(locations: Location[]): string[] {
  const specs = getProductCsvColumnSpecs(locations);
  const branchStockKeys = specs.filter((s) => s.isDynamicLocation).map((s) => s.key);
  return [
    'Name',
    'Barcode',
    ...branchStockKeys,
    'CostPrice',
    'RetailPrice',
    'SourceType',
    'PaymentStatus',
  ];
}

export type SmartCsvHeaderGroupId =
  | 'identity'
  | 'variants_specs'
  | 'branch_stock'
  | 'pricing'
  | 'sourcing_payment';

export interface SmartCsvHeaderGroupSummary {
  id: SmartCsvHeaderGroupId;
  title: string;
  headers: string[];
}

/**
 * Intelligently maps arbitrary uploaded CSV column headers into semantic groups
 * for grouped temp-product preview and validation diagnostics.
 */
export function groupUploadedCsvHeaders(
  rawHeaders: string[],
  locations: Location[]
): SmartCsvHeaderGroupSummary[] {
  const specs = getProductCsvColumnSpecs(locations);
  const aliasToSpec = new Map<string, CsvColumnSpec>();
  specs.forEach((spec) => {
    aliasToSpec.set(normalizeHeader(spec.key), spec);
    (spec.aliases || []).forEach((al) => aliasToSpec.set(normalizeHeader(al), spec));
  });

  const buckets: Record<SmartCsvHeaderGroupId, string[]> = {
    identity: [],
    variants_specs: [],
    branch_stock: [],
    pricing: [],
    sourcing_payment: [],
  };

  rawHeaders.forEach((h) => {
    const norm = normalizeHeader(h);
    if (!norm) return;
    const spec = aliasToSpec.get(norm);
    if (spec) {
      if (spec.isDynamicLocation || spec.key === 'Quantity' || spec.key === 'MinStockAlert') {
        buckets.branch_stock.push(h);
      } else if (spec.key === 'Name' || spec.key === 'Barcode' || spec.key === 'Code' || spec.key === 'ProductType' || spec.key === 'Category') {
        buckets.identity.push(h);
      } else if (spec.group === 'pricing') {
        buckets.pricing.push(h);
      } else if (spec.group === 'sourcing') {
        buckets.sourcing_payment.push(h);
      } else {
        buckets.variants_specs.push(h);
      }
      return;
    }

    if (norm.startsWith('stock') || locations.some((l) => normalizeHeader(l.code) === norm || normalizeHeader(l.name) === norm)) {
      buckets.branch_stock.push(h);
    } else if (['cost', 'price', 'retail', 'wholesale', 'tax', 'gst', 'discount', 'mrp'].some((k) => norm.includes(k))) {
      buckets.pricing.push(h);
    } else if (['source', 'supplier', 'vendor', 'bill', 'payment', 'loom'].some((k) => norm.includes(k))) {
      buckets.sourcing_payment.push(h);
    } else if (['name', 'barcode', 'code', 'sku', 'type', 'category'].some((k) => norm.includes(k))) {
      buckets.identity.push(h);
    } else {
      buckets.variants_specs.push(h);
    }
  });

  const defs: Array<{ id: SmartCsvHeaderGroupId; title: string }> = [
    { id: 'identity', title: 'Product & Barcode' },
    { id: 'variants_specs', title: 'Color, Size & Specs' },
    { id: 'branch_stock', title: 'Branch Stock' },
    { id: 'pricing', title: 'Pricing & Tax' },
    { id: 'sourcing_payment', title: 'Source & Payment' },
  ];

  return defs
    .map((d) => ({ id: d.id, title: d.title, headers: buckets[d.id] }))
    .filter((g) => g.headers.length > 0);
}

export function getTransferCsvColumnSpecs(locations: Location[]): CsvColumnSpec[] {
  const shortCodes = locations.map((l) => getLocationReceiptShortCode(l, locations));
  const exampleFrom = shortCodes[2] || shortCodes[0] || 'CLW';
  const exampleTo = shortCodes[0] || 'MFS';

  return [
    {
      key: 'TransferNumber',
      group: 'identification',
      required: true,
      description: 'Transfer batch / STN reference ID (rows sharing ID group into one STN)',
      aliases: ['TrfNo', 'Ref', 'Batch'],
      example: 'TRF-2026-101',
    },
    {
      key: 'FromLocation',
      group: 'stock',
      required: true,
      description: `Source branch receipt short code or name (${shortCodes.join(', ') || 'MAIN'})`,
      aliases: ['From', 'Source', 'Origin', 'SourceLocation'],
      example: exampleFrom,
    },
    {
      key: 'ToLocation',
      group: 'stock',
      required: true,
      description: `Destination branch receipt short code or name (${shortCodes.join(', ') || 'MAIN'})`,
      aliases: ['To', 'Destination', 'Dest', 'DestinationLocation'],
      example: exampleTo,
    },
    {
      key: 'FabricCodeOrRollId',
      group: 'identification',
      required: true,
      description: 'Exact SKU Code, Roll ID, Barcode, or Product Name',
      aliases: ['FabricCode', 'Code', 'SKU', 'RollId', 'Fabric', 'Product'],
      example: 'ITEM-001',
    },
    {
      key: 'QuantityMeters',
      group: 'stock',
      required: true,
      description: 'Quantity / meterage to transfer from origin branch',
      aliases: ['Quantity', 'Meters', 'Qty'],
      example: '35.0',
    },
    {
      key: 'Status',
      group: 'sourcing',
      description: 'in_transit (deducts origin & awaits receive) or received (instant transfer)',
      aliases: ['TransferStatus'],
      example: 'in_transit',
    },
    {
      key: 'TransferredBy',
      group: 'sourcing',
      description: 'Staff dispatcher name',
      aliases: ['User', 'Dispatcher', 'By'],
      example: 'Warehouse Dispatcher',
    },
    {
      key: 'Notes',
      group: 'notes_variants',
      description: 'Dispatch remarks or transfer reason',
      aliases: ['Reason', 'Remarks'],
      example: 'Weekly showroom replenishment',
    },
  ];
}

/**
 * Robust CSV Line Parser
 * Handles commas inside quoted strings, escaped quotes, and CRLF/LF newlines.
 */
export function parseCsvText(csvText: string): { headers: string[]; rows: Record<string, string>[] } {
  // Strip UTF-8 Byte Order Mark if present
  const clean = csvText.replace(/^\uFEFF/, '').trim();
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
 * Filters a column spec list to the user's selected column keys while always preserving
 * column order and keeping required columns (Name) intact.
 */
export function filterCsvSpecsBySelectedColumns(
  specs: CsvColumnSpec[],
  selectedColumnKeys?: string[]
): CsvColumnSpec[] {
  if (!selectedColumnKeys || selectedColumnKeys.length === 0) {
    return specs;
  }
  const selectedSet = new Set(selectedColumnKeys);
  const filtered = specs.filter((s) => s.required || selectedSet.has(s.key));
  return filtered.length > 0 ? filtered : specs;
}

/**
 * Generates a headers-only Product CSV Template aligned 1-to-1
 * with getProductCsvColumnSpecs(locations) and user-selected columns.
 */
export function generateProductsCsvTemplate(
  locations: Location[],
  _suppliers: Supplier[],
  selectedColumnKeys?: string[]
): string {
  const allSpecs = getProductCsvColumnSpecs(locations);
  const specs = filterCsvSpecsBySelectedColumns(allSpecs, selectedColumnKeys);
  return specs.map((s) => s.key).join(',');
}

/**
 * Generates Full Product Catalog CSV Export aligned 1-to-1 with getProductCsvColumnSpecs(locations)
 */
export function generateProductsCsvExport(
  fabrics: FabricItem[],
  locations: Location[],
  _suppliers: Supplier[],
  selectedColumnKeys?: string[]
): string {
  const allSpecs = getProductCsvColumnSpecs(locations);
  const specs = filterCsvSpecsBySelectedColumns(allSpecs, selectedColumnKeys);
  const headers = specs.map((s) => s.key).join(',');
  const effectiveLocations: Location[] =
    locations.length > 0
      ? locations
      : [
          {
            id: 'loc_main',
            name: 'Main Branch',
            code: 'MAIN',
            type: 'showroom',
            address: '',
            phone: '',
            taxNumber: '',
          },
        ];

  const rows = fabrics.map((f) => {
    const discType = f.discountType || (f.isOfferItem && f.offerDiscountPercent ? 'percentage' : '');
    const discVal = f.discountValue !== undefined ? f.discountValue : (f.offerDiscountPercent || 0);
    const totalQty = effectiveLocations.reduce((sum, loc) => sum + (f.stockByLocation?.[loc.id] || 0), 0);

    const locStockByHeader: Record<string, string> = {};
    effectiveLocations.forEach((loc) => {
      const headerKey = getLocationStockCsvHeader(loc, effectiveLocations);
      locStockByHeader[headerKey] = (f.stockByLocation?.[loc.id] || 0).toFixed(1);
    });

    const colorSizeSerialized = (f.variants || [])
      .map((v) => {
        const varTotal = Object.values(v.stockByLocation || {}).reduce((s, q) => s + (Number(q) || 0), 0);
        const priceOptsStr = serializeColorSizeVariantPriceOptions(v.priceOptions);
        const core = `${v.color || ''}|${v.colorHex || '#64748b'}|${v.size || 'Free'}|${v.sku || ''}|${Number(v.retailPrice ?? f.retailPrice ?? 0).toFixed(2)}|${Number(v.costPrice ?? f.costPrice ?? 0).toFixed(2)}`;
        return `${priceOptsStr ? `${core}|${priceOptsStr}` : core}:${varTotal}`;
      })
      .join(';');

    const rowMap: Record<string, string | number> = {
      Name: sanitizeCsvField(f.name),
      Barcode: sanitizeCsvField(f.barcode),
      Code: sanitizeCsvField(f.code),
      ProductType: sanitizeCsvField(f.productType || (f.unit === 'pieces' ? 'ready_made' : 'yards')),
      Category: sanitizeCsvField(f.category),
      Weave: sanitizeCsvField(f.weave),
      Color: sanitizeCsvField(f.color),
      ColorHex: sanitizeCsvField(f.colorHex),
      Size: sanitizeCsvField(f.size || ''),
      WidthInches: f.widthInches ?? 0,
      GSM: f.gsm ?? 0,
      RollId: sanitizeCsvField(f.rollId || ''),
      BatchNumber: sanitizeCsvField(f.batchNumber || ''),
      DyeLotNumber: sanitizeCsvField(f.dyeLotNumber || ''),
      Unit: sanitizeCsvField(f.unit),
      MfdDate: sanitizeCsvField(f.mfdDate || ''),
      ExpiryDate: sanitizeCsvField(f.expiryDate || ''),
      CostPrice: Number(f.costPrice || 0).toFixed(2),
      RetailPrice: Number(f.retailPrice || 0).toFixed(2),
      WholesalePrice: Number(f.wholesalePrice || 0).toFixed(2),
      MinWholesaleQty: f.minWholesaleQty ?? 30,
      TaxRatePercent: f.taxRatePercent ?? 0,
      HSNCode: sanitizeCsvField(f.hsnCode),
      DiscountType: sanitizeCsvField(discType),
      DiscountValue: discVal,
      Quantity: totalQty.toFixed(1),
      MinStockAlert: f.minStockAlert ?? 0,
      ...locStockByHeader,
      SourceType: sanitizeCsvField(f.sourceType || 'supplier'),
      SupplierName: sanitizeCsvField(f.supplierName || ''),
      PurchaseBillRef: sanitizeCsvField(f.purchaseBillRef || ''),
      PaymentStatus: 'paid',
      PaymentMethod: 'bank_transfer',
      LoomNumber: sanitizeCsvField(f.loomNumber || ''),
      Notes: sanitizeCsvField(f.description || ''),
      SameBarcodeMultiPrice: f.allowSameBarcodeMultiPrice ? 'TRUE' : 'FALSE',
      BarcodePriceVariants: sanitizeCsvField(
        (f.barcodePriceVariants || [])
          .map((v) => `${v.label}:${v.retailPrice}`)
          .join(';')
      ),
      MultiVariantEnabled: f.allowSingleBarcodeMultiVariant ? 'TRUE' : 'FALSE',
      ColorSizeVariants: sanitizeCsvField(colorSizeSerialized),
    };

    return specs.map((s) => (rowMap[s.key] !== undefined ? rowMap[s.key] : '')).join(',');
  });

  return `${headers}\n${rows.join('\n')}`;
}

/**
 * Generates a headers-only Stock Transfer CSV Template aligned with transfer column specs.
 */
export function generateTransfersCsvTemplate(locations: Location[], _fabrics: FabricItem[]): string {
  const specs = getTransferCsvColumnSpecs(locations);
  return specs.map((s) => s.key).join(',');
}

/**
 * Joins cells into a formula-neutralized CSV row via sanitizeCsvField.
 */
export function buildCsvRow(cells: Array<string | number | boolean | null | undefined>): string {
  return cells.map((cell) => sanitizeCsvField(cell)).join(',');
}

/**
 * Downloads CSV content reliably in both browser iframes and Electron shells:
 * prepends UTF-8 BOM (\uFEFF) so Excel preserves currency/Unicode characters,
 * and defers URL.revokeObjectURL so async download streams never truncate to 0 bytes.
 */
export function downloadCsvFile(
  filename: string,
  csvLinesOrContent: string | string[]
): boolean {
  try {
    const raw = Array.isArray(csvLinesOrContent)
      ? csvLinesOrContent.join('\n')
      : String(csvLinesOrContent || '');
    const withBom = raw.startsWith('\uFEFF') ? raw : `\uFEFF${raw}`;
    const safeName = filename.toLowerCase().endsWith('.csv') ? filename : `${filename}.csv`;
    const blob = new Blob([withBom], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', safeName);
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      try {
        if (link.parentNode) link.parentNode.removeChild(link);
      } catch {
        // Ignore cleanup errors
      }
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore cleanup errors
      }
    }, 2000);
    return true;
  } catch (err) {
    console.error('Failed to download CSV file:', err);
    return false;
  }
}
