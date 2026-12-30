import React, { useState, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  FileSpreadsheet,
  Upload,
  Download,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ArrowRightLeft,
  DollarSign,
  Building2,
  Layers,
  HelpCircle,
  FileText,
  RotateCcw,
  Plus,
  Eye,
  Check,
  PackageCheck,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Wallet,
  Landmark,
  Tag,
  Trash2,
  Percent,
  CheckSquare,
  Square,
  Sliders,
  Sparkles,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Barcode,
} from 'lucide-react';
import { BulkImageManagerModal } from './BulkImageManagerModal';
import {
  parseCsvText,
  normalizeHeader,
  generateProductsCsvTemplate,
  generateProductsCsvExport,
  generateTransfersCsvTemplate,
  downloadCsvFile,
  getLocationReceiptShortCode,
  getProductCsvColumnSpecs,
  getTransferCsvColumnSpecs,
  filterCsvSpecsBySelectedColumns,
  getEssentialCsvColumnKeys,
  groupUploadedCsvHeaders,
  SmartCsvHeaderGroupSummary,
} from '../../utils/csvHelpers';
import { FabricItem, Location, UnitOfMeasure, BarcodePriceVariant, ProductVariant } from '../../types';
import { sanitizeCsvField } from '../../utils/securityUtils';
import { safeImageSrc } from '../../utils/imageUtils';
import {
  getProductExpiryStatus,
  groupItemsBySharedBarcode,
  normalizeProductDateInput,
  parseColorSizeVariantPriceOptions,
  parseCsvNumber,
  recomputeFabricStockFromVariants,
} from '../../utils/productInventoryUtils';

interface BulkCsvManagerProps {
  onClose?: () => void;
  onNavigateToMatrix?: () => void;
  onNavigateToTransfers?: () => void;
}

interface ParsedProductRow {
  rowNumber: number;
  name: string;
  code: string;
  productType: 'yards' | 'ready_made';
  category: FabricItem['category'];
  weave: FabricItem['weave'];
  color: string;
  colorHex: string;
  widthInches: number;
  gsm: number;
  rollId: string;
  batchNumber: string;
  dyeLotNumber?: string;
  mfdDate?: string;
  expiryDate?: string;
  unit: UnitOfMeasure;
  costPrice: number;
  retailPrice: number;
  wholesalePrice: number;
  minWholesaleQty: number;
  taxRatePercent: number;
  hsnCode: string;
  discountType?: 'percentage' | 'fixed';
  discountValue?: number;
  minStockAlert?: number;
  sourceType: 'supplier' | 'own_production';
  supplierName: string;
  supplierId?: string;
  purchaseBillRef: string;
  paymentStatus: 'credit' | 'paid';
  paymentMethod: 'cash' | 'bank_transfer' | 'cheque';
  stockByLocation: Record<string, number>;
  totalStock: number;
  totalCost: number;
  barcode: string;
  loomNumber?: string;
  notes?: string;
  size?: string;
  allowSingleBarcodeMultiVariant?: boolean;
  variants?: ProductVariant[];
  allowSameBarcodeMultiPrice?: boolean;
  barcodePriceVariants?: BarcodePriceVariant[];
  ratesSource?: 'separate' | 'calculated_markup' | 'missing_cost';
  costHeaderMatched?: string;
  retailHeaderMatched?: string;
  errors: string[];
  warnings: string[];
  isValid: boolean;
}

interface ParsedTransferRow {
  rowNumber: number;
  transferNumber: string;
  fromLocationId: string;
  fromLocationName: string;
  toLocationId: string;
  toLocationName: string;
  fabricCodeOrRollId: string;
  fabricId?: string;
  fabricName?: string;
  quantityMeters: number;
  availableStockAtOrigin: number;
  status: 'in_transit' | 'received';
  transferredBy: string;
  notes?: string;
  errors: string[];
  warnings: string[];
  isValid: boolean;
}

export const BulkCsvManager: React.FC<BulkCsvManagerProps> = ({
  onClose,
  onNavigateToMatrix,
  onNavigateToTransfers,
}) => {
  const {
    locations,
    currentLocation,
    suppliers,
    fabrics,
    addSupplier,
    bulkAddFabrics,
    bulkStockTransfers,
    storeSettings,
    addActivityLog,
  } = useApp();

  const currencySymbol = getCurrencySymbol(storeSettings);

  const [activeTab, setActiveTab] = useState<'products' | 'transfers'>('products');
  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file');
  const [pastedText, setPastedText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [autoCreateSuppliers, setAutoCreateSuppliers] = useState(true);
  const [csvError, setCsvError] = useState<string | null>(null);

  // Result / Success summary state
  const [importResult, setImportResult] = useState<{
    type: 'products' | 'transfers';
    count: number;
    totalUnits: number;
    financialSummary?: {
      totalBills: number;
      totalCost: number;
      creditPayable: number;
      immediatePaid: number;
    };
    transferSummary?: {
      routesCount: number;
    };
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Parsed data state
  const [parsedProducts, setParsedProducts] = useState<ParsedProductRow[]>([]);
  const [parsedTransfers, setParsedTransfers] = useState<ParsedTransferRow[]>([]);
  const [selectedProductRowNumbers, setSelectedProductRowNumbers] = useState<number[]>([]);
  const [detectedLocationCols, setDetectedLocationCols] = useState<Array<{ header: string; locName: string; shortCode: string }>>([]);
  const [missingEssentialHeaders, setMissingEssentialHeaders] = useState<string[]>([]);
  const [uploadedHeaderGroups, setUploadedHeaderGroups] = useState<SmartCsvHeaderGroupSummary[]>([]);
  const [strictEssentialsValidation, setStrictEssentialsValidation] = useState<boolean>(true);
  const [productPreviewMode, setProductPreviewMode] = useState<'grouped' | 'flat'>('grouped');
  const [groupedSlideByBarcode, setGroupedSlideByBarcode] = useState<Record<string, number>>({});
  const [lastRawCsvText, setLastRawCsvText] = useState<string>('');
  const [showBulkImageModal, setShowBulkImageModal] = useState<boolean>(false);
  const [previewPage, setPreviewPage] = useState<number>(1);
  const PREVIEW_PAGE_SIZE = 50;

  const productColumnSpecs = getProductCsvColumnSpecs(locations);
  const transferColumnSpecs = getTransferCsvColumnSpecs(locations);

  const [showColumnSelector, setShowColumnSelector] = useState<boolean>(false);
  const [selectedCsvColumns, setSelectedCsvColumns] = useState<string[]>(() =>
    getProductCsvColumnSpecs(locations).map((s) => s.key)
  );

  const ensureSelectedColumnsIncludeName = (cols: string[]) => {
    const validKeys = new Set(productColumnSpecs.map((s) => s.key));
    const filtered = cols.filter((k) => validKeys.has(k));
    if (!filtered.includes('Name')) filtered.unshift('Name');
    return filtered;
  };

  // -------------------------------------------------------------
  // Template Download Handlers
  // -------------------------------------------------------------
  const handleDownloadProductTemplate = () => {
    const activeCols = ensureSelectedColumnsIncludeName(selectedCsvColumns);
    const csvContent = generateProductsCsvTemplate(locations, suppliers, activeCols);
    downloadCsvFile('textile_products_import_template.csv', csvContent);
  };

  const handleExportCurrentCatalog = () => {
    if (fabrics.length === 0) return;
    const activeCols = ensureSelectedColumnsIncludeName(selectedCsvColumns);
    const csvContent = generateProductsCsvExport(fabrics, locations, suppliers, activeCols);
    downloadCsvFile(`textile_catalog_export_${new Date().toISOString().slice(0, 10)}.csv`, csvContent);
  };

  const handleDownloadTransferTemplate = () => {
    const csvContent = generateTransfersCsvTemplate(locations, fabrics);
    downloadCsvFile('textile_stock_transfer_template.csv', csvContent);
  };

  // -------------------------------------------------------------
  // File Change & Read
  // -------------------------------------------------------------
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (activeTab === 'products') {
        parseAndValidateProducts(text);
      } else {
        parseAndValidateTransfers(text);
      }
    };
    reader.readAsText(file);
  };

  const handlePasteProcess = () => {
    if (!pastedText.trim()) return;
    setFileName('pasted_csv_data.csv');
    if (activeTab === 'products') {
      parseAndValidateProducts(pastedText);
    } else {
      parseAndValidateTransfers(pastedText);
    }
  };

  const handleClear = () => {
    setCsvError(null);
    setParsedProducts([]);
    setParsedTransfers([]);
    setSelectedProductRowNumbers([]);
    setDetectedLocationCols([]);
    setMissingEssentialHeaders([]);
    setUploadedHeaderGroups([]);
    setGroupedSlideByBarcode({});
    setLastRawCsvText('');
    setPreviewPage(1);
    setFileName(null);
    setPastedText('');
    setImportResult(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // -------------------------------------------------------------
  // Product CSV Validation & Parsing
  // -------------------------------------------------------------
  const parseAndValidateProducts = (rawText: string, strictOverride?: boolean) => {
    const useStrictEssentials = strictOverride ?? strictEssentialsValidation;
    setLastRawCsvText(rawText);
    setCsvError(null);
    const { headers, rows } = parseCsvText(rawText);
    if (rows.length === 0) {
      setCsvError('The CSV does not contain any data rows.');
      return;
    }

    setUploadedHeaderGroups(groupUploadedCsvHeaders(headers, locations));
    setGroupedSlideByBarcode({});

    // Standard non-location headers must NEVER be hijacked as branch stock columns
    const reservedNormHeaders = new Set<string>([
      'name', 'fabricname', 'productname', 'itemname', 'title',
      'barcode', 'upc', 'ean', 'code', 'sku', 'itemcode', 'productcode',
      'producttype', 'classification', 'type', 'itemtype', 'prodtype',
      'category', 'fabrictype', 'weave', 'weavetype', 'structure',
      'color', 'shade', 'colour', 'colorhex', 'hex',
      'widthinches', 'width', 'widthin', 'gsm', 'weight',
      'rollid', 'roll', 'boltid', 'rollno', 'batchnumber', 'batch', 'batchno',
      'dyelotnumber', 'dyelot', 'lotnumber', 'shadebatch', 'unit', 'uom',
      'mfddate', 'mfd', 'manufacturedate', 'manufacturingdate', 'mfgdate', 'mfg',
      'expirydate', 'expdate', 'exp', 'expiry', 'expirationdate', 'bestbefore',
      'costprice', 'cost', 'purchaseprice', 'buyprice', 'buyingprice', 'cp', 'unitcost', 'purchaserate',
      'retailprice', 'salesprice', 'saleprice', 'sellingprice', 'sellprice', 'retail', 'mrp', 'sp', 'price', 'rate',
      'wholesaleprice', 'wholesale', 'wsprice', 'bulkprice', 'minwholesaleqty', 'moq', 'minwholesale', 'wholesaleminqty',
      'taxratepercent', 'taxrate', 'gst', 'tax', 'hsncode', 'hsn', 'hs',
      'discounttype', 'disctype', 'promotype', 'discountvalue', 'discount', 'disc', 'discountamount', 'discountpercent',
      'quantity', 'totalquantity', 'qty', 'totalqty', 'stock', 'meters', 'initialstock', 'totalstock', 'totalcost',
      'minstockalert', 'minstock', 'reorderlevel', 'minalert',
      'sourcetype', 'source', 'origin', 'suppliername', 'supplier', 'mill', 'vendor', 'party',
      'purchasebillref', 'billref', 'billno', 'invoiceno', 'paymentstatus', 'payment', 'billstatus',
      'paymentmethod', 'paymethod', 'method', 'mode', 'loomnumber', 'loom', 'loomno',
      'notes', 'description', 'remarks', 'comment',
      'size', 'garmentsize', 'dimensions',
      'multivariantenabled', 'allowsinglebarcodemultivariant', 'multivariant', 'hasvariants',
      'colorsizevariants', 'variantdetails', 'variantslist', 'colorsizes',
      'samebarcodemultiprice', 'multiprice', 'allowsamebarcode', 'allowsamebarcodemultiprice',
      'barcodepricevariants', 'pricevariants', 'variants',
    ]);

    // Build exact collision-free alias lookup for system locations (receipt short codes first)
    const exactLocAliasMap: Record<string, Location> = {};
    locations.forEach((loc) => {
      const receiptShort = getLocationReceiptShortCode(loc, locations);
      const rawCandidates = [
        `stock_${receiptShort}`,
        receiptShort,
        `stock_${loc.code}`,
        loc.code,
        `stock_${loc.name}`,
        loc.name,
        `stock_${loc.id}`,
        loc.id,
      ].filter(Boolean);

      rawCandidates.forEach((alias) => {
        const normAlias = normalizeHeader(alias);
        if (normAlias && !exactLocAliasMap[normAlias]) {
          exactLocAliasMap[normAlias] = loc;
        }
      });
    });

    // Match location headers strictly against registered system aliases
    const locationHeaderMapping: Record<string, string> = {};
    const matchedColsSummary: Array<{ header: string; locName: string; shortCode: string }> = [];
    headers.forEach((h) => {
      const norm = normalizeHeader(h);
      if (!norm || reservedNormHeaders.has(norm)) return;
      const matchedLoc = exactLocAliasMap[norm];
      if (matchedLoc) {
        locationHeaderMapping[h] = matchedLoc.id;
        matchedColsSummary.push({
          header: h,
          locName: matchedLoc.name,
          shortCode: getLocationReceiptShortCode(matchedLoc, locations),
        });
      }
    });
    setDetectedLocationCols(matchedColsSummary);

    // Check Essential Headers coverage (Name, Barcode, all Stock_<BRANCH>, CostPrice, RetailPrice, SourceType, PaymentStatus)
    const normHeadersSet = new Set(headers.map((h) => normalizeHeader(h)));
    const matchedLocIdsSet = new Set(Object.values(locationHeaderMapping));
    const missingEssentials: string[] = [];
    if (!['name', 'fabricname', 'productname', 'itemname', 'title'].some((k) => normHeadersSet.has(k))) {
      missingEssentials.push('Name');
    }
    if (!['barcode', 'upc', 'bar_code', 'ean'].some((k) => normHeadersSet.has(normalizeHeader(k)))) {
      missingEssentials.push('Barcode');
    }
    locations.forEach((loc) => {
      if (!matchedLocIdsSet.has(loc.id)) {
        missingEssentials.push(`Stock_${getLocationReceiptShortCode(loc, locations)}`);
      }
    });
    if (!['costprice', 'cost', 'purchaseprice', 'buyprice', 'buyingprice', 'cp', 'unitcost', 'purchaserate'].some((k) => normHeadersSet.has(k))) {
      missingEssentials.push('CostPrice');
    }
    if (!['retailprice', 'salesprice', 'saleprice', 'sellingprice', 'sellprice', 'retail', 'mrp', 'sp', 'price', 'rate'].some((k) => normHeadersSet.has(k))) {
      missingEssentials.push('RetailPrice');
    }
    if (!['sourcetype', 'source', 'origin'].some((k) => normHeadersSet.has(k))) {
      missingEssentials.push('SourceType');
    }
    if (!['paymentstatus', 'payment', 'billstatus'].some((k) => normHeadersSet.has(k))) {
      missingEssentials.push('PaymentStatus');
    }
    setMissingEssentialHeaders(missingEssentials);

    const parsedList: ParsedProductRow[] = [];
    const batchTs = Date.now().toString().slice(-6);
    const batchFallbackBillRef = `PB-CSV-${batchTs.slice(-5)}`;

    rows.forEach((row, idx) => {
      const rowNum = idx + 2; // header is row 1
      const errors: string[] = [];
      const warnings: string[] = [];

      // Helper to find value by field variations (exact match pass first, then exclusion-guarded substring pass)
      const getVal = (possibleKeys: string[], excludeWords?: string[]): string => {
        // Pass 1: Exact match on normalized keys
        for (const p of possibleKeys) {
          const normP = normalizeHeader(p);
          for (const rawKey of Object.keys(row)) {
            const normKey = normalizeHeader(rawKey);
            if (normKey === normP) {
              return (row[rawKey] || '').trim();
            }
          }
        }

        // Pass 2: Prefix / substring match with strict exclusion guard
        for (const p of possibleKeys) {
          const normP = normalizeHeader(p);
          for (const rawKey of Object.keys(row)) {
            const normKey = normalizeHeader(rawKey);
            if (excludeWords && excludeWords.some((ex) => normKey.includes(normalizeHeader(ex)))) {
              continue;
            }
            if (normKey.includes(normP) || (normKey.length >= 4 && normP.startsWith(normKey))) {
              return (row[rawKey] || '').trim();
            }
          }
        }
        return '';
      };

      const rawName = getVal(['name', 'fabricname', 'productname', 'itemname', 'title']);
      const name = rawName.length > 200 ? rawName.slice(0, 200) : rawName;
      if (rawName.length > 200) {
        warnings.push('Product Name exceeded 200 characters and was trimmed for cloud sync compatibility.');
      }
      const rawBarcode = getVal(['barcode', 'upc', 'bar_code', 'ean']);
      const rawCode = getVal(['code', 'sku', 'itemcode', 'productcode']);
      const barcode = rawBarcode || `BAR-${batchTs}-${String(idx + 1).padStart(4, '0')}`;
      const code = rawCode || barcode;

      const rawProductType = getVal(['producttype', 'classification', 'type', 'itemtype', 'prodtype']).toLowerCase();
      const rawCategory = getVal(['category', 'fabrictype']);
      const rawWeave = getVal(['weave', 'weavetype', 'structure']);
      const color = getVal(['color', 'shade', 'colour']) || '';
      const colorHex = getVal(['colorhex', 'hex']) || '';
      const size = getVal(['size', 'garmentsize', 'dimensions']) || '';
      const parsedWidth = parseCsvNumber(getVal(['widthinches', 'width', 'widthin']));
      const widthInches = !isNaN(parsedWidth) && parsedWidth >= 0 ? parsedWidth : 0;
      const parsedGsm = parseCsvNumber(getVal(['gsm', 'weight']));
      const gsm = !isNaN(parsedGsm) && parsedGsm >= 0 ? parsedGsm : 0;
      const rollId = getVal(['rollid', 'roll', 'boltid', 'rollno']) || (code ? `ROL-${code}` : '');
      const batchNumber = getVal(['batchnumber', 'batch', 'batchno']) || '';
      const dyeLotNumber = getVal(['dyelotnumber', 'dyelot', 'lotnumber', 'shadebatch']) || '';
      const rawUnit = getVal(['unit', 'uom']).toLowerCase();
      const rawMfd = getVal(['mfddate', 'mfd', 'manufacturedate', 'manufacturingdate', 'mfgdate', 'mfg']);
      const rawExp = getVal(['expirydate', 'expdate', 'exp', 'expiry', 'expirationdate', 'bestbefore']);
      const mfdDate = normalizeProductDateInput(rawMfd);
      const expiryDate = normalizeProductDateInput(rawExp);
      if (rawMfd && !mfdDate) {
        warnings.push(`Invalid MFD date "${rawMfd}" (expected YYYY-MM-DD); ignored.`);
      }
      if (rawExp && !expiryDate) {
        warnings.push(`Invalid Expiry date "${rawExp}" (expected YYYY-MM-DD); ignored.`);
      }
      if (mfdDate && expiryDate && expiryDate < mfdDate) {
        warnings.push(`Expiry Date (${expiryDate}) is earlier than MFD Date (${mfdDate}).`);
      }
      if (expiryDate) {
        const expCheck = getProductExpiryStatus(
          expiryDate,
          storeSettings.alertSettings?.expiryLookaheadDays ?? 30
        );
        if (expCheck.status === 'expired') {
          warnings.push(`Product is already expired (EXP: ${expiryDate}).`);
        } else if (expCheck.status === 'expiring_soon' && expCheck.daysRemaining !== null) {
          warnings.push(`Product expires soon (${expCheck.daysRemaining}d left, EXP: ${expiryDate}).`);
        }
      }

      // Determine Product Type: yards vs ready_made
      let productType: 'yards' | 'ready_made' = 'yards';
      if (
        rawProductType.includes('ready') ||
        rawProductType.includes('garment') ||
        rawProductType.includes('stitch') ||
        rawProductType.includes('piece') ||
        rawUnit.includes('piece') ||
        rawUnit.includes('pcs')
      ) {
        productType = 'ready_made';
      }

      // Safe, dedicated independent price extractors:
      // Guarantee that Cost Price and Sales/Retail Price are NEVER confused or mapped to the same column.
      const extractCostPrice = (): { val: number; matchedHeader: string } => {
        // Priority 1: Exact matches for common cost/purchase headers
        const exactCostHeaders = [
          'costprice', 'cost', 'purchaseprice', 'buyprice', 'buyingprice',
          'purchasecost', 'unitcost', 'costrate', 'buyrate', 'purchaserate',
          'cp', 'productcost', 'costperunit', 'costpermtr', 'costperyard',
          'inwardcost', 'inwardprice', 'procurementcost', 'procurementprice',
          'ourcost', 'basecost', 'cost_price', 'purchase_price', 'buy_price'
        ];
        for (const target of exactCostHeaders) {
          const normTarget = normalizeHeader(target);
          for (const rawKey of Object.keys(row)) {
            if (normalizeHeader(rawKey) === normTarget) {
              const parsed = parseCsvNumber(row[rawKey]);
              if (!isNaN(parsed) && parsed >= 0) return { val: parsed, matchedHeader: rawKey };
            }
          }
        }

        // Priority 2: Substring containing cost/purchase/buy/cp keyword, strictly excluding sales/retail/mrp/customer/sp
        for (const rawKey of Object.keys(row)) {
          const normKey = normalizeHeader(rawKey);
          if (['retail', 'sale', 'sell', 'mrp', 'wholesale', 'ws', 'customer', 'sp'].some((ex) => normKey.includes(ex))) {
            continue;
          }
          if (['cost', 'purchase', 'buy', 'inward', 'procure', 'cp'].some((kw) => normKey.includes(kw))) {
            const parsed = parseCsvNumber(row[rawKey]);
            if (!isNaN(parsed) && parsed >= 0) return { val: parsed, matchedHeader: rawKey };
          }
        }

        return { val: 0, matchedHeader: '' };
      };

      const extractRetailPrice = (matchedCostHeader: string): { val: number; matchedHeader: string } => {
        // Priority 1: Exact matches for common sales / retail headers
        const exactRetailHeaders = [
          'retailprice', 'salesprice', 'saleprice', 'sellingprice', 'sellprice',
          'retail', 'salesrate', 'salerate', 'sellingrate', 'retailrate',
          'customerprice', 'mrp', 'sp', 'salescost', 'salepriceperunit',
          'productprice', 'itemprice', 'unitprice', 'price', 'rate',
          'sales_price', 'retail_price', 'selling_price', 'sale_rate'
        ];
        for (const target of exactRetailHeaders) {
          const normTarget = normalizeHeader(target);
          for (const rawKey of Object.keys(row)) {
            // NEVER reuse the header that was already matched for cost
            if (rawKey === matchedCostHeader) continue;
            if (normalizeHeader(rawKey) === normTarget) {
              const parsed = parseCsvNumber(row[rawKey]);
              if (!isNaN(parsed) && parsed >= 0) return { val: parsed, matchedHeader: rawKey };
            }
          }
        }

        // Priority 2: Substring containing sale/retail/mrp/price/rate, strictly excluding cost/purchase/buy
        for (const rawKey of Object.keys(row)) {
          if (rawKey === matchedCostHeader) continue;
          const normKey = normalizeHeader(rawKey);
          if (['cost', 'purchase', 'buy', 'inward', 'procure', 'wholesale', 'ws', 'cp'].some((ex) => normKey.includes(ex))) {
            continue;
          }
          if (['retail', 'sale', 'sell', 'mrp', 'price', 'rate', 'sp'].some((kw) => normKey.includes(kw))) {
            const parsed = parseCsvNumber(row[rawKey]);
            if (!isNaN(parsed) && parsed >= 0) return { val: parsed, matchedHeader: rawKey };
          }
        }

        return { val: 0, matchedHeader: '' };
      };

      const extractWholesalePrice = (matchedCostHeader: string, matchedRetailHeader: string): number => {
        const exactWsHeaders = [
          'wholesaleprice', 'wholesale', 'wsprice', 'wholesalerate', 'wsrate',
          'bulkprice', 'bulkrate', 'dealerprice', 'b2bprice'
        ];
        for (const target of exactWsHeaders) {
          const normTarget = normalizeHeader(target);
          for (const rawKey of Object.keys(row)) {
            if (rawKey === matchedCostHeader || rawKey === matchedRetailHeader) continue;
            if (normalizeHeader(rawKey) === normTarget) {
              const parsed = parseCsvNumber(row[rawKey]);
              if (!isNaN(parsed) && parsed >= 0) return parsed;
            }
          }
        }
        for (const rawKey of Object.keys(row)) {
          if (rawKey === matchedCostHeader || rawKey === matchedRetailHeader) continue;
          const normKey = normalizeHeader(rawKey);
          if (['cost', 'purchase', 'buy', 'retail', 'sale', 'sell', 'mrp', 'cp'].some((ex) => normKey.includes(ex))) {
            continue;
          }
          if (['wholesale', 'bulk', 'dealer', 'b2b', 'ws'].some((kw) => normKey.includes(kw))) {
            const parsed = parseCsvNumber(row[rawKey]);
            if (!isNaN(parsed) && parsed >= 0) return parsed;
          }
        }
        return 0;
      };

      const costExtract = extractCostPrice();
      const retailExtract = extractRetailPrice(costExtract.matchedHeader);

      const costPrice = costExtract.val;
      let retailPrice = 0;
      let ratesSource: 'separate' | 'calculated_markup' | 'missing_cost' = 'separate';

      if (retailExtract.val > 0) {
        retailPrice = retailExtract.val;
        ratesSource = costPrice > 0 ? 'separate' : 'missing_cost';
      } else if (costPrice > 0) {
        retailPrice = costPrice;
        ratesSource = 'separate';
      }

      if (costPrice === 0 && retailPrice > 0) {
        ratesSource = 'missing_cost';
        warnings.push('Cost Price was not provided in CSV. Selling Price is preserved; Cost is 0.');
      }

      const wsRaw = extractWholesalePrice(costExtract.matchedHeader, retailExtract.matchedHeader);
      const wholesalePrice = wsRaw > 0 ? wsRaw : 0;
      const parsedMinWsQty = parseCsvNumber(getVal(['minwholesaleqty', 'moq', 'minwholesale', 'wholesaleminqty']));
      const minWholesaleQty = !isNaN(parsedMinWsQty) && parsedMinWsQty > 0 ? parsedMinWsQty : 30;
      const parsedMinStockAlert = parseCsvNumber(getVal(['minstockalert', 'minstock', 'reorderlevel', 'minalert']));
      const minStockAlert = !isNaN(parsedMinStockAlert) && parsedMinStockAlert >= 0 ? parsedMinStockAlert : undefined;

      const parsedTax = parseCsvNumber(getVal(['taxratepercent', 'taxrate', 'gst', 'tax']));
      const taxRatePercent = !isNaN(parsedTax) && parsedTax >= 0 ? parsedTax : 0;
      const hsnCode = getVal(['hsncode', 'hsn', 'hs']) || '';

      // Parse Barcode Auto-Discount (Percentage or Fixed Amount)
      const rawDiscType = getVal(['discounttype', 'disctype', 'discount_type', 'promotype']).toLowerCase();
      const parsedDisc = parseCsvNumber(getVal(['discountvalue', 'discount', 'disc', 'discountamount', 'discountval', 'discountpercent', 'discount_val']));
      const rawDiscVal = !isNaN(parsedDisc) && parsedDisc > 0 ? parsedDisc : 0;

      let discountType: 'percentage' | 'fixed' | undefined = undefined;
      let discountValue: number | undefined = undefined;

      if (rawDiscVal > 0) {
        if (
          rawDiscType.includes('fix') ||
          rawDiscType.includes('amt') ||
          rawDiscType.includes('flat') ||
          rawDiscType.includes('rs') ||
          rawDiscType.includes('curr') ||
          rawDiscType.includes('lkr')
        ) {
          discountType = 'fixed';
          discountValue = Number(rawDiscVal.toFixed(2));
          if (discountValue >= retailPrice) {
            warnings.push(`Fixed discount (${discountValue}) is equal to or exceeds Retail Price (${retailPrice}).`);
          }
        } else {
          // Default to percentage
          discountType = 'percentage';
          discountValue = Math.min(100, Math.max(0, rawDiscVal));
          if (rawDiscVal > 100) {
            warnings.push(`Discount percentage ${rawDiscVal}% capped at 100%.`);
          }
        }
      }

      const rawSource = getVal(['sourcetype', 'source', 'origin']).toLowerCase();
      const supplierName = getVal(['suppliername', 'supplier', 'mill', 'vendor', 'party']);
      const purchaseBillRef = getVal(['purchasebillref', 'billref', 'billno', 'invoiceno']) || batchFallbackBillRef;
      const rawPayStatus = getVal(['paymentstatus', 'payment', 'billstatus']).toLowerCase();
      const rawPayMethod = getVal(['paymentmethod', 'paymethod', 'method', 'mode']).toLowerCase();
      const loomNumber = getVal(['loomnumber', 'loom', 'loomno']);
      const notes = getVal(['notes', 'remarks', 'comment']);

      // Validate required fields (including Essentials Only rules)
      if (!name) {
        errors.push('Name is required.');
      }
      if (!rawBarcode) {
        if (useStrictEssentials) {
          errors.push('Barcode is required.');
        } else {
          warnings.push(`Barcode blank — auto-assigned ${barcode}.`);
        }
      }
      if (costPrice <= 0) {
        if (useStrictEssentials) {
          errors.push('CostPrice (> 0) is required.');
        } else {
          warnings.push('Cost Price is 0 or negative.');
        }
      }
      if (retailPrice <= 0 || !retailExtract.matchedHeader) {
        if (useStrictEssentials) {
          errors.push('RetailPrice (> 0) is required.');
        } else {
          warnings.push('RetailPrice is missing or 0.');
        }
      }
      if (retailPrice < costPrice && retailPrice > 0) {
        warnings.push('Retail Price is less than Cost Price (negative margin).');
      }
      if (!rawSource) {
        if (useStrictEssentials) {
          errors.push('SourceType (supplier / own_production) is required.');
        } else {
          warnings.push('SourceType omitted — defaulted to supplier.');
        }
      }
      if (!rawPayStatus) {
        if (useStrictEssentials) {
          errors.push('PaymentStatus (credit / paid) is required.');
        } else {
          warnings.push('PaymentStatus omitted — defaulted to credit.');
        }
      }

      // Determine Source Type
      let sourceType: 'supplier' | 'own_production' = 'supplier';
      if (rawSource.includes('own') || rawSource.includes('mill') || rawSource.includes('prod') || (!supplierName && loomNumber)) {
        sourceType = 'own_production';
      }

      // Match Supplier
      let matchedSupplierId: string | undefined;
      if (sourceType === 'supplier' && supplierName) {
        const sQuery = supplierName.toLowerCase();
        const found = suppliers.find(
          (s) => (s.name && s.name.toLowerCase() === sQuery) || (s.companyName && s.companyName.toLowerCase() === sQuery)
        );
        if (found) {
          matchedSupplierId = found.id;
        } else {
          warnings.push(`Supplier "${supplierName}" is not registered. ${autoCreateSuppliers ? 'Will be auto-registered.' : 'Assign to default.'}`);
        }
      }

      // Stock by location + Quantity fallback / reconciliation
      const stockByLocation: Record<string, number> = {};
      let branchSumStock = 0;

      // Extract from mapped system branch headers (e.g. Stock_MFS, Stock_CLW, etc.)
      Object.entries(locationHeaderMapping).forEach(([colHeader, locId]) => {
        const val = parseCsvNumber(row[colHeader]);
        if (!isNaN(val) && val > 0) {
          stockByLocation[locId] = parseFloat(((stockByLocation[locId] || 0) + val).toFixed(2));
          branchSumStock += val;
        }
      });

      // Validate that multi-branch Stock_<CODE> headers have valid numeric entries when present
      if (useStrictEssentials && locations.length > 0) {
        const missingLocCells = locations.filter((loc) => {
          const matchedCol = Object.entries(locationHeaderMapping).find(([, lid]) => lid === loc.id)?.[0];
          if (!matchedCol) return true;
          const cellVal = String(row[matchedCol] ?? '').trim();
          return cellVal === '';
        });
        if (missingLocCells.length > 0 && missingLocCells.length === locations.length && !getVal(['quantity', 'totalquantity', 'qty', 'totalqty', 'stock', 'meters', 'initialstock', 'totalstock'])) {
          errors.push(`Stock branch columns (${locations.map((l) => `Stock_${getLocationReceiptShortCode(l, locations)}`).join(', ')}) are required.`);
        } else if (missingLocCells.length > 0 && missingLocCells.length < locations.length) {
          warnings.push(
            `Blank branch stock for ${missingLocCells.map((l) => `Stock_${getLocationReceiptShortCode(l, locations)}`).join(', ')} (treated as 0).`
          );
        }
      }

      const rawQtyStr = getVal(['quantity', 'totalquantity', 'qty', 'totalqty', 'stock', 'meters', 'initialstock', 'totalstock']);
      const parsedQty = parseCsvNumber(rawQtyStr);
      const hasExplicitQty = !isNaN(parsedQty) && parsedQty > 0;

      let totalStock = parseFloat(branchSumStock.toFixed(2));
      if (branchSumStock > 0 && hasExplicitQty && Math.abs(parsedQty - branchSumStock) > 0.05) {
        warnings.push(
          `Quantity column (${parsedQty}) differs from branch columns total (${branchSumStock.toFixed(1)}); using branch breakdown.`
        );
      } else if (branchSumStock === 0 && hasExplicitQty) {
        const targetLocId = currentLocation?.id || locations[0]?.id || 'loc_main';
        stockByLocation[targetLocId] = parseFloat(parsedQty.toFixed(2));
        totalStock = parseFloat(parsedQty.toFixed(2));
      }

      const totalCost = Number((costPrice * totalStock).toFixed(2));

      // Category sanitization: load from master categories
      const validCategories: string[] = (storeSettings.customCategories && storeSettings.customCategories.length > 0)
        ? storeSettings.customCategories
        : ['Silk', 'Cotton', 'Linen', 'Wool', 'Brocade', 'Chiffon', 'Georgette', 'Denim', 'Velvet'];
      const category = (rawCategory ? (validCategories.find((c) => c.toLowerCase() === rawCategory.toLowerCase()) || rawCategory) : '') as any;

      // Weave sanitization: keep empty if not in CSV (no auto-fill dummy)
      const validWeaves: FabricItem['weave'][] = ['Plain', 'Satin', 'Twill', 'Jacquard', 'Handloom', 'Embroidery'];
      const weave = (rawWeave ? (validWeaves.find((w) => w.toLowerCase() === rawWeave.toLowerCase()) || rawWeave) : '') as any;

      // Unit sanitization
      const validUnits: UnitOfMeasure[] = ['yards', 'pieces', 'meters', 'rolls'];
      const defaultUnit: UnitOfMeasure = productType === 'ready_made' ? 'pieces' : 'yards';
      const unit = (validUnits.find((u) => u.toLowerCase() === rawUnit.toLowerCase()) || defaultUnit) as UnitOfMeasure;

      // Payment Status
      const paymentStatus: 'credit' | 'paid' = rawPayStatus.includes('paid') || rawPayStatus.includes('cash') || rawPayStatus.includes('settled') ? 'paid' : 'credit';
      const paymentMethod: 'cash' | 'bank_transfer' | 'cheque' = rawPayMethod.includes('cash')
        ? 'cash'
        : rawPayMethod.includes('cheque')
        ? 'cheque'
        : 'bank_transfer';

      // Same Barcode Multi-Price Variants
      const rawMultiPrice = getVal(['samebarcodemultiprice', 'multiprice', 'allowsamebarcode', 'allowsamebarcodemultiprice']).toLowerCase();
      const allowSameBarcodeMultiPrice = rawMultiPrice === 'true' || rawMultiPrice === 'yes' || rawMultiPrice === '1';

      const rawVariants = getVal(['barcodepricevariants', 'pricevariants', 'variants']);
      let barcodePriceVariants: BarcodePriceVariant[] | undefined;
      if (rawVariants) {
        const parts = rawVariants.split(';');
        const list: BarcodePriceVariant[] = [];
        parts.forEach((p, idx) => {
          const [lbl, prc] = p.split(':');
          const parsedPrice = parseFloat(prc);
          if (lbl && !isNaN(parsedPrice)) {
            list.push({
              id: `var_csv_${Date.now()}_${idx}`,
              label: lbl.trim(),
              retailPrice: parsedPrice,
            });
          }
        });
        if (list.length > 0) {
          barcodePriceVariants = list;
        }
      }

      // Multi-Variant (Colors & Sizes under Single Barcode)
      const rawMultiVarFlag = getVal([
        'multivariantenabled',
        'allowsinglebarcodemultivariant',
        'multivariant',
        'hasvariants',
      ]).toLowerCase();
      const rawColorSizeVariants = getVal([
        'colorsizevariants',
        'variantdetails',
        'variantslist',
        'colorsizes',
      ]);
      const parsedVariants: ProductVariant[] = [];
      if (rawColorSizeVariants) {
        const primaryLocId =
          Object.keys(stockByLocation).find((k) => (stockByLocation[k] || 0) > 0) ||
          currentLocation?.id ||
          locations[0]?.id ||
          'loc_main';

        rawColorSizeVariants
          .split(';')
          .map((s) => s.trim())
          .filter(Boolean)
          .forEach((entry, vIdx) => {
            const colonIdx = entry.lastIndexOf(':');
            const metaPart = colonIdx >= 0 ? entry.slice(0, colonIdx) : entry;
            const qtyPart = colonIdx >= 0 ? parseFloat(entry.slice(colonIdx + 1)) : 0;
            const qtyVal = !isNaN(qtyPart) && qtyPart > 0 ? qtyPart : 0;

            const fields = metaPart.split('|').map((f) => f.trim());
            const vColor = fields[0] || color || 'Standard';
            const vHex = fields[1] && fields[1].startsWith('#') ? fields[1] : (colorHex || '#64748b');
            const vSize = fields[2] || size || 'Free';
            const vSku = fields[3] || undefined;
            const vRetail = fields[4] && !isNaN(parseFloat(fields[4])) ? parseFloat(fields[4]) : undefined;
            const vCost = fields[5] && !isNaN(parseFloat(fields[5])) ? parseFloat(fields[5]) : undefined;
            const vPriceOptions = fields[6] ? parseColorSizeVariantPriceOptions(fields[6]) : [];

            parsedVariants.push({
              id: `var_csv_${rowNum}_${vIdx}_${Date.now().toString().slice(-4)}`,
              color: vColor,
              colorHex: vHex,
              size: vSize,
              sku: vSku,
              retailPrice: vRetail,
              costPrice: vCost,
              ...(vPriceOptions.length > 0 ? { priceOptions: vPriceOptions } : {}),
              stockByLocation: qtyVal > 0 ? { [primaryLocId]: qtyVal } : {},
            });
          });
      }

      const allowSingleBarcodeMultiVariant =
        rawMultiVarFlag === 'true' ||
        rawMultiVarFlag === 'yes' ||
        rawMultiVarFlag === '1' ||
        parsedVariants.length > 0;

      if (allowSingleBarcodeMultiVariant && parsedVariants.length > 0 && totalStock === 0) {
        const rolledUp = recomputeFabricStockFromVariants(parsedVariants, locations);
        Object.assign(stockByLocation, rolledUp);
        totalStock = Object.values(stockByLocation).reduce((a, b) => a + (Number(b) || 0), 0);
      }

      parsedList.push({
        rowNumber: rowNum,
        name,
        code,
        productType,
        category,
        weave,
        color,
        colorHex,
        size: size || undefined,
        allowSingleBarcodeMultiVariant,
        variants: parsedVariants.length > 0 ? parsedVariants : undefined,
        widthInches,
        gsm,
        rollId,
        batchNumber,
        dyeLotNumber: dyeLotNumber || undefined,
        mfdDate,
        expiryDate,
        unit,
        costPrice,
        retailPrice,
        wholesalePrice,
        minWholesaleQty,
        taxRatePercent,
        hsnCode,
        discountType,
        discountValue,
        minStockAlert,
        sourceType,
        supplierName: supplierName || '',
        supplierId: matchedSupplierId,
        purchaseBillRef,
        paymentStatus,
        paymentMethod,
        stockByLocation,
        totalStock,
        totalCost: Number((costPrice * totalStock).toFixed(2)),
        barcode,
        loomNumber,
        notes,
        allowSameBarcodeMultiPrice: allowSameBarcodeMultiPrice || (barcodePriceVariants && barcodePriceVariants.length > 0) || false,
        barcodePriceVariants,
        ratesSource,
        costHeaderMatched: costExtract.matchedHeader,
        retailHeaderMatched: retailExtract.matchedHeader,
        errors,
        warnings,
        isValid: errors.length === 0,
      });
    });

    setParsedProducts(parsedList);
    setPreviewPage(1);
    setSelectedProductRowNumbers(parsedList.filter((p) => p.isValid).map((p) => p.rowNumber));
  };

  // -------------------------------------------------------------
  // Transfer CSV Validation & Parsing
  // -------------------------------------------------------------
  const parseAndValidateTransfers = (rawText: string) => {
    setCsvError(null);
    const { headers: _, rows } = parseCsvText(rawText);
    if (rows.length === 0) {
      setCsvError('The CSV does not contain any data rows.');
      return;
    }

    const locMap: Record<string, string> = {};
    locations.forEach((l) => {
      const receiptShort = getLocationReceiptShortCode(l, locations);
      locMap[normalizeHeader(receiptShort)] = l.id;
      locMap[normalizeHeader(l.code)] = l.id;
      locMap[normalizeHeader(l.name)] = l.id;
      locMap[normalizeHeader(l.id)] = l.id;
    });

    const parsedList: ParsedTransferRow[] = [];

    rows.forEach((row, idx) => {
      const rowNum = idx + 2;
      const errors: string[] = [];
      const warnings: string[] = [];

      const getVal = (possibleKeys: string[], excludeWords?: string[]): string => {
        for (const p of possibleKeys) {
          const normP = normalizeHeader(p);
          for (const rawKey of Object.keys(row)) {
            const normKey = normalizeHeader(rawKey);
            if (normKey === normP) {
              return (row[rawKey] || '').trim();
            }
          }
        }
        for (const p of possibleKeys) {
          const normP = normalizeHeader(p);
          for (const rawKey of Object.keys(row)) {
            const normKey = normalizeHeader(rawKey);
            if (excludeWords && excludeWords.some((ex) => normKey.includes(normalizeHeader(ex)))) {
              continue;
            }
            if (normKey.includes(normP) || normP.includes(normKey)) {
              return (row[rawKey] || '').trim();
            }
          }
        }
        return '';
      };

      const transferNumber = getVal(['transfernumber', 'trfno', 'ref', 'batch']) || `TRF-${Date.now().toString().slice(-4)}-${idx + 1}`;
      const rawFrom = getVal(['fromlocation', 'from', 'source', 'origin', 'sourcelocation']);
      const rawTo = getVal(['tolocation', 'to', 'destination', 'dest', 'destinationlocation']);
      const fabricCodeOrRollId = getVal(['fabriccodeorrollid', 'fabriccode', 'code', 'sku', 'rollid', 'fabric', 'product']);
      const parsedTransferQty = parseCsvNumber(getVal(['quantitymeters', 'quantity', 'meters', 'qty']));
      const quantityMeters = !isNaN(parsedTransferQty) && parsedTransferQty > 0 ? parsedTransferQty : 0;
      const rawStatus = getVal(['status', 'transferstatus']).toLowerCase();
      const transferredBy = getVal(['transferredby', 'user', 'dispatcher', 'by']) || 'CSV Batch Dispatch';
      const notes = getVal(['notes', 'reason', 'remarks']);

      // Resolve Locations strictly (no silent wrong-branch fallback on typo)
      const fromLocationId = locMap[normalizeHeader(rawFrom)] || '';
      const toLocationId = locMap[normalizeHeader(rawTo)] || '';

      const fromLocObj = locations.find((l) => l.id === fromLocationId);
      const toLocObj = locations.find((l) => l.id === toLocationId);

      if (!rawFrom) {
        errors.push('Origin branch (FromLocation) is missing.');
      } else if (!fromLocObj) {
        errors.push(`Could not match origin location: "${rawFrom}".`);
      }

      if (!rawTo) {
        errors.push('Destination branch (ToLocation) is missing.');
      } else if (!toLocObj) {
        errors.push(`Could not match destination location: "${rawTo}".`);
      }

      if (fromLocationId === toLocationId) {
        errors.push('Origin and destination locations cannot be the same branch.');
      }

      if (quantityMeters <= 0) {
        errors.push('Transfer quantity must be greater than 0 meters.');
      }

      // Resolve Fabric
      const fQuery = (fabricCodeOrRollId || '').toLowerCase().trim();
      const matchedFabric = fQuery
        ? fabrics.find(
            (f) =>
              (f.code && f.code.toLowerCase() === fQuery) ||
              (f.rollId && f.rollId.toLowerCase() === fQuery) ||
              (f.barcode && f.barcode.toLowerCase() === fQuery) ||
              (f.name && f.name.toLowerCase() === fQuery)
          )
        : undefined;

      let availableStock = 0;
      if (!fabricCodeOrRollId) {
        errors.push('Fabric code / Roll ID is required.');
      } else if (!matchedFabric) {
        errors.push(`Fabric "${fabricCodeOrRollId}" does not exist in inventory.`);
      } else {
        availableStock = matchedFabric.stockByLocation?.[fromLocationId] || 0;
        if (availableStock < quantityMeters) {
          warnings.push(
            `Insufficient stock at origin (${fromLocObj?.name || 'Origin'}: has ${availableStock}m, transfer requests ${quantityMeters}m).`
          );
        }
      }

      const status: 'in_transit' | 'received' = rawStatus.includes('rec') || rawStatus.includes('direct') || rawStatus.includes('done') ? 'received' : 'in_transit';

      parsedList.push({
        rowNumber: rowNum,
        transferNumber,
        fromLocationId,
        fromLocationName: fromLocObj?.name || rawFrom,
        toLocationId,
        toLocationName: toLocObj?.name || rawTo,
        fabricCodeOrRollId,
        fabricId: matchedFabric?.id,
        fabricName: matchedFabric?.name || fabricCodeOrRollId,
        quantityMeters,
        availableStockAtOrigin: availableStock,
        status,
        transferredBy,
        notes,
        errors,
        warnings,
        isValid: errors.length === 0,
      });
    });

    setParsedTransfers(parsedList);
  };

  // -------------------------------------------------------------
  // Execution: Bulk Add Products & Post Accounts
  // -------------------------------------------------------------
  const handleExecuteProductsImport = () => {
    setCsvError(null);
    const validItems = parsedProducts.filter((p) => p.isValid);
    if (validItems.length === 0) {
      setCsvError('No valid products to import. Please resolve the highlighted errors.');
      return;
    }

    setIsProcessing(true);

    try {
      // Step 1: Check and auto-create suppliers if needed
      const supplierIdLookup: Record<string, string> = {};
      suppliers.forEach((s) => {
        if (s.name) {
          supplierIdLookup[s.name.toLowerCase()] = s.id;
        }
      });

      validItems.forEach((item) => {
        if (item.sourceType === 'supplier' && item.supplierName && !item.supplierId) {
          const supNameKey = item.supplierName.toLowerCase();
          if (supplierIdLookup[supNameKey]) {
            item.supplierId = supplierIdLookup[supNameKey];
          } else if (autoCreateSuppliers) {
            // Auto register supplier
            const newSup = addSupplier({
              name: item.supplierName,
              companyName: item.supplierName,
              category: 'Weaving Mill',
              contactPerson: 'Accounts Desk',
              phone: '+1 (555) 000-0000',
              email: `accounts@${item.supplierName.toLowerCase().replace(/[^a-z]/g, '')}.com`,
              city: 'Metro City',
              address: 'Industrial Textile District',
              paymentTerms: item.paymentStatus === 'credit' ? '30_days' : 'advance',
              taxId: 'TX-0000-A1',
            });
            supplierIdLookup[supNameKey] = newSup.id;
            item.supplierId = newSup.id;
          }
        }
      });

      // Step 2: Format items with supplier billing
      const batchPayload = validItems.map((item) => {
        const supId = item.supplierId || suppliers[0]?.id;

        return {
          fabric: {
            code: item.code,
            barcode: item.barcode,
            name: item.name,
            productType: item.productType,
            category: item.category,
            weave: item.weave,
            color: item.color,
            colorHex: item.colorHex,
            widthInches: item.widthInches,
            gsm: item.gsm,
            rollId: item.rollId || (item.code ? `ROL-${item.code}` : ''),
            batchNumber: item.batchNumber || '',
            dyeLotNumber: item.dyeLotNumber,
            mfdDate: item.mfdDate,
            expiryDate: item.expiryDate,
            unit: item.unit,
            stockByLocation: item.stockByLocation,
            costPrice: item.costPrice,
            retailPrice: item.retailPrice,
            wholesalePrice: item.wholesalePrice,
            minWholesaleQty: item.minWholesaleQty || 30,
            minStockAlert: item.minStockAlert,
            taxRatePercent: item.taxRatePercent,
            hsnCode: item.hsnCode,
            discountType: item.discountType,
            discountValue: item.discountValue,
            isOfferItem: Boolean(item.discountValue && item.discountValue > 0),
            offerDiscountPercent: item.discountType === 'percentage' ? item.discountValue : undefined,
            featuredImage: '',
            description: item.notes || '',
            sourceType: item.sourceType,
            supplierId: item.sourceType === 'supplier' ? supId : undefined,
            supplierName: item.sourceType === 'supplier' ? item.supplierName : undefined,
            purchaseBillRef: item.purchaseBillRef,
            loomNumber: item.loomNumber,
            addedDate: new Date().toISOString().slice(0, 10),
            size: item.size,
            allowSingleBarcodeMultiVariant: item.allowSingleBarcodeMultiVariant || undefined,
            variants: item.variants,
            allowSameBarcodeMultiPrice: item.allowSameBarcodeMultiPrice,
            barcodePriceVariants: item.barcodePriceVariants,
          },
          supplierBilling:
            item.sourceType === 'supplier'
              ? {
                  recordInAccount: true,
                  paymentStatus: item.paymentStatus,
                  paymentMethod: item.paymentMethod,
                  totalCost: item.totalCost,
                  billRef: item.purchaseBillRef,
                  notes: item.notes,
                }
              : undefined,
        };
      });

      // Step 3: Atomic Batch Execution
      const result = bulkAddFabrics(batchPayload);

      // Log action to audit logs
      addActivityLog({
        actionType: 'bulk_csv_imported',
        summary: `Bulk CSV Import: ${result.addedCount} items (${result.totalMeters} units) processed`,
        details: `Imported with strict zero-autofill rule. Total Value: ${currencySymbol}${result.totalCost.toLocaleString()}`,
        referenceId: `CSV-IMP-${Date.now().toString().slice(-6)}`,
      });

      // Financial stats for notification (bill-wise count)
      const totalBills = new Set(
        validItems
          .filter((i) => i.sourceType === 'supplier')
          .map((i) => `${i.supplierId || i.supplierName || 'default'}::${i.purchaseBillRef}`)
      ).size;
      const creditPayable = validItems
        .filter((i) => i.sourceType === 'supplier' && i.paymentStatus === 'credit')
        .reduce((sum, i) => sum + i.totalCost, 0);
      const immediatePaid = validItems
        .filter((i) => i.sourceType === 'supplier' && i.paymentStatus === 'paid')
        .reduce((sum, i) => sum + i.totalCost, 0);

      setImportResult({
        type: 'products',
        count: result.addedCount,
        totalUnits: result.totalMeters,
        financialSummary: {
          totalBills,
          totalCost: result.totalCost,
          creditPayable,
          immediatePaid,
        },
      });

      setParsedProducts([]);
      setSelectedProductRowNumbers([]);
      setDetectedLocationCols([]);
      setPreviewPage(1);
      setFileName(null);
    } catch (err: any) {
      setCsvError(`Import failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // -------------------------------------------------------------
  // Execution: Bulk Stock Transfers
  // -------------------------------------------------------------
  const handleExecuteTransfers = () => {
    setCsvError(null);
    const validTransfers = parsedTransfers.filter((t) => t.isValid && t.fabricId);
    if (validTransfers.length === 0) {
      setCsvError('No valid stock transfers to execute. Please review the errors.');
      return;
    }

    setIsProcessing(true);

    try {
      // Group transfers by transferNumber, fromLocation, toLocation, status
      const groupedTransfers: Record<
        string,
        {
          fromLocationId: string;
          toLocationId: string;
          transferNumber: string;
          status: 'in_transit' | 'received';
          transferredBy: string;
          notes?: string;
          items: { fabricId: string; fabricName: string; quantity: number; unit: UnitOfMeasure }[];
        }
      > = {};

      validTransfers.forEach((item) => {
        const groupKey = `${item.transferNumber}_${item.fromLocationId}_${item.toLocationId}_${item.status}`;
        if (!groupedTransfers[groupKey]) {
          groupedTransfers[groupKey] = {
            fromLocationId: item.fromLocationId,
            toLocationId: item.toLocationId,
            transferNumber: item.transferNumber,
            status: item.status,
            transferredBy: item.transferredBy,
            notes: item.notes,
            items: [],
          };
        }

        groupedTransfers[groupKey].items.push({
          fabricId: item.fabricId!,
          fabricName: item.fabricName || 'Fabric Roll',
          quantity: item.quantityMeters,
          unit: 'meters',
        });
      });

      const batchList = Object.values(groupedTransfers);
      const res = bulkStockTransfers(batchList);

      setImportResult({
        type: 'transfers',
        count: validTransfers.length,
        totalUnits: res.totalMeters,
        transferSummary: {
          routesCount: batchList.length,
        },
      });

      setParsedTransfers([]);
      setFileName(null);
    } catch (err: any) {
      setCsvError(`Transfer failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // -------------------------------------------------------------
  // Bulk Actions on Parsed Products Preview Table
  // -------------------------------------------------------------
  const handleSelectAllProducts = () => {
    setSelectedProductRowNumbers(parsedProducts.map((p) => p.rowNumber));
  };

  const handleSelectValidProducts = () => {
    setSelectedProductRowNumbers(parsedProducts.filter((p) => p.isValid).map((p) => p.rowNumber));
  };

  const handleDeselectAllProducts = () => {
    setSelectedProductRowNumbers([]);
  };

  const handleToggleProductSelect = (rowNum: number) => {
    setSelectedProductRowNumbers((prev) =>
      prev.includes(rowNum) ? prev.filter((r) => r !== rowNum) : [...prev, rowNum]
    );
  };

  const handleApplyBulkMarkup = (markupPercent: number) => {
    if (selectedProductRowNumbers.length === 0) return;
    setParsedProducts((prev) =>
      prev.map((p) => {
        if (!selectedProductRowNumbers.includes(p.rowNumber)) return p;
        const newRetail = Number((p.costPrice * (1 + markupPercent / 100)).toFixed(2));
        const newWs = Number((p.costPrice * (1 + (markupPercent * 0.5) / 100)).toFixed(2));
        const warnings = p.warnings.filter(
          (w) => !w.includes('negative margin') && !w.includes('Retail Price is less than Cost Price')
        );
        return {
          ...p,
          retailPrice: newRetail,
          wholesalePrice: newWs,
          ratesSource: 'separate',
          warnings,
        };
      })
    );
  };

  const handleBulkSetCategory = (cat: FabricItem['category']) => {
    if (selectedProductRowNumbers.length === 0) return;
    setParsedProducts((prev) =>
      prev.map((p) => (selectedProductRowNumbers.includes(p.rowNumber) ? { ...p, category: cat } : p))
    );
  };

  const handleBulkSetSupplier = (supId: string) => {
    if (selectedProductRowNumbers.length === 0) return;
    if (supId === 'own_production') {
      setParsedProducts((prev) =>
        prev.map((p) =>
          selectedProductRowNumbers.includes(p.rowNumber)
            ? {
                ...p,
                sourceType: 'own_production',
                supplierName: '',
                supplierId: undefined,
                warnings: p.warnings.filter((w) => !w.includes('Supplier')),
              }
            : p
        )
      );
      return;
    }
    const sup = suppliers.find((s) => s.id === supId);
    if (!sup) return;
    setParsedProducts((prev) =>
      prev.map((p) =>
        selectedProductRowNumbers.includes(p.rowNumber)
          ? {
              ...p,
              sourceType: 'supplier',
              supplierId: sup.id,
              supplierName: sup.name,
              warnings: p.warnings.filter((w) => !w.includes('Supplier')),
            }
          : p
      )
    );
  };

  const handleBulkSetTax = (taxRate: number) => {
    if (selectedProductRowNumbers.length === 0) return;
    setParsedProducts((prev) =>
      prev.map((p) => (selectedProductRowNumbers.includes(p.rowNumber) ? { ...p, taxRatePercent: taxRate } : p))
    );
  };

  const handleBulkDeleteSelectedRows = () => {
    if (selectedProductRowNumbers.length === 0) return;
    setParsedProducts((prev) => prev.filter((p) => !selectedProductRowNumbers.includes(p.rowNumber)));
    setSelectedProductRowNumbers([]);
  };

  const handleExportCleanCsv = () => {
    if (parsedProducts.length === 0) return;
    const allSpecs = getProductCsvColumnSpecs(locations);
    const activeCols = ensureSelectedColumnsIncludeName(selectedCsvColumns);
    const specs = filterCsvSpecsBySelectedColumns(allSpecs, activeCols);
    const headers = specs.map((s) => s.key).join(',');

    const rows = parsedProducts.map((p) => {
      const locStockByHeader: Record<string, string> = {};
      locations.forEach((l) => {
        const headerKey = `Stock_${getLocationReceiptShortCode(l, locations)}`;
        locStockByHeader[headerKey] = (p.stockByLocation?.[l.id] || 0).toFixed(1);
      });

      const colorSizeSerialized = (p.variants || [])
        .map((v) => {
          const totalVarQty = Object.values(v.stockByLocation || {}).reduce<number>((s, q) => s + (Number(q) || 0), 0);
          return `${v.color}|${v.colorHex || '#64748b'}|${v.size}|${v.sku || ''}|${v.retailPrice ?? ''}|${v.costPrice ?? ''}:${totalVarQty}`;
        })
        .join(';');

      const rowMap: Record<string, string | number> = {
        Name: sanitizeCsvField(p.name),
        Barcode: sanitizeCsvField(p.barcode),
        Code: sanitizeCsvField(p.code),
        ProductType: sanitizeCsvField(p.productType),
        Category: sanitizeCsvField(p.category),
        Weave: sanitizeCsvField(p.weave),
        Color: sanitizeCsvField(p.color),
        ColorHex: sanitizeCsvField(p.colorHex),
        Size: sanitizeCsvField(p.size || ''),
        WidthInches: p.widthInches,
        GSM: p.gsm,
        RollId: sanitizeCsvField(p.rollId),
        BatchNumber: sanitizeCsvField(p.batchNumber),
        DyeLotNumber: sanitizeCsvField(p.dyeLotNumber || ''),
        Unit: sanitizeCsvField(p.unit),
        MfdDate: sanitizeCsvField(p.mfdDate || ''),
        ExpiryDate: sanitizeCsvField(p.expiryDate || ''),
        CostPrice: p.costPrice.toFixed(2),
        RetailPrice: p.retailPrice.toFixed(2),
        WholesalePrice: p.wholesalePrice.toFixed(2),
        MinWholesaleQty: p.minWholesaleQty,
        TaxRatePercent: p.taxRatePercent,
        HSNCode: sanitizeCsvField(p.hsnCode),
        DiscountType: sanitizeCsvField(p.discountType || ''),
        DiscountValue: p.discountValue ?? 0,
        Quantity: p.totalStock.toFixed(1),
        MinStockAlert: p.minStockAlert ?? 0,
        ...locStockByHeader,
        SourceType: sanitizeCsvField(p.sourceType),
        SupplierName: sanitizeCsvField(p.supplierName),
        PurchaseBillRef: sanitizeCsvField(p.purchaseBillRef),
        PaymentStatus: sanitizeCsvField(p.paymentStatus),
        PaymentMethod: sanitizeCsvField(p.paymentMethod),
        LoomNumber: sanitizeCsvField(p.loomNumber || ''),
        Notes: sanitizeCsvField(p.notes || ''),
        MultiVariantEnabled: p.allowSingleBarcodeMultiVariant ? 'TRUE' : 'FALSE',
        ColorSizeVariants: sanitizeCsvField(colorSizeSerialized),
        SameBarcodeMultiPrice: p.allowSameBarcodeMultiPrice ? 'TRUE' : 'FALSE',
        BarcodePriceVariants: sanitizeCsvField(
          (p.barcodePriceVariants || []).map((v) => `${v.label}:${v.retailPrice}`).join(';')
        ),
      };

      return specs.map((s) => (rowMap[s.key] !== undefined ? rowMap[s.key] : '')).join(',');
    });
    downloadCsvFile('validated_textile_products.csv', [headers, ...rows].join('\n'));
  };

  // -------------------------------------------------------------
  // Financial & Stats Calculations
  // -------------------------------------------------------------
  const totalProductsCost = parsedProducts.reduce((sum, p) => sum + (p.isValid ? p.totalCost : 0), 0);
  const totalProductsMeters = parsedProducts.reduce((sum, p) => sum + (p.isValid ? p.totalStock : 0), 0);
  const totalCreditPayables = parsedProducts
    .filter((p) => p.isValid && p.sourceType === 'supplier' && p.paymentStatus === 'credit')
    .reduce((sum, p) => sum + p.totalCost, 0);
  const totalImmediateCashPaid = parsedProducts
    .filter((p) => p.isValid && p.sourceType === 'supplier' && p.paymentStatus === 'paid')
    .reduce((sum, p) => sum + p.totalCost, 0);

  const totalTransferMeters = parsedTransfers.reduce((sum, t) => sum + (t.isValid ? t.quantityMeters : 0), 0);

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden mb-6">
      {/* Header bar */}
      <div className="bg-slate-900 text-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-600 rounded-lg text-white">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold tracking-wide">BULK CSV IMPORT & TRANSFER CENTER</h2>
              <span className="text-[10px] uppercase font-bold bg-indigo-500/30 text-indigo-300 border border-indigo-500/40 px-2 py-0.5 rounded">
                Automated Accounts & Stock
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Bulk populate inventory with supplier purchase bills, ledgers, or execute inter-branch transfers in seconds.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowGuide(!showGuide)}
            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-700"
          >
            <HelpCircle className="w-3.5 h-3.5 text-indigo-400" />
            <span>{showGuide ? 'Hide Column Guide' : 'CSV Heading Guide'}</span>
            {showGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {onClose && (
            <button
              onClick={onClose}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white rounded text-xs transition-colors"
            >
              Close
            </button>
          )}
        </div>
      </div>

      {/* Main Mode Tabs */}
      <div className="bg-slate-100/80 border-b border-slate-200 px-4 pt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setActiveTab('products');
              handleClear();
            }}
            className={`pb-2.5 px-4 text-xs font-bold transition-all border-b-2 flex items-center gap-2 ${
              activeTab === 'products'
                ? 'border-indigo-600 text-indigo-700 bg-white rounded-t-lg shadow-xs'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-4 h-4 text-indigo-600" />
            <span>1. Bulk Products & Supplier Stock-In</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 font-mono">
              Auto-Accounts
            </span>
          </button>

          <button
            onClick={() => {
              setActiveTab('transfers');
              handleClear();
            }}
            className={`pb-2.5 px-4 text-xs font-bold transition-all border-b-2 flex items-center gap-2 ${
              activeTab === 'transfers'
                ? 'border-indigo-600 text-indigo-700 bg-white rounded-t-lg shadow-xs'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowRightLeft className="w-4 h-4 text-purple-600" />
            <span>2. Bulk Inter-Branch Transfers</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-purple-50 text-purple-700 font-mono">
              Stock Check
            </span>
          </button>
        </div>

        {/* Template Download & Sample Data Quick Action */}
        <div className="flex items-center gap-2 pb-2 flex-wrap">
          {activeTab === 'products' ? (
            <>
              <button
                type="button"
                onClick={() => setShowColumnSelector((prev) => !prev)}
                className={`px-2.5 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 border shadow-xs transition-colors cursor-pointer ${
                  showColumnSelector
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                }`}
                title="Choose which CSV column headers to include in your Template & Exports"
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>Select Columns ({selectedCsvColumns.length}/{productColumnSpecs.length})</span>
              </button>
              <button
                onClick={handleDownloadProductTemplate}
                className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-indigo-700 rounded text-xs font-semibold flex items-center gap-1.5 border border-indigo-200 shadow-xs transition-colors cursor-pointer"
                title={`Download CSV Template (${selectedCsvColumns.length} selected columns)`}
              >
                <Download className="w-3.5 h-3.5 text-indigo-600" />
                <span>Download Template ({selectedCsvColumns.length} Cols)</span>
              </button>
              {fabrics.length > 0 && (
                <button
                  onClick={handleExportCurrentCatalog}
                  className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 rounded text-xs font-semibold flex items-center gap-1.5 border border-slate-300 shadow-xs transition-colors cursor-pointer"
                  title="Export all current catalog products & branch stock quantities to CSV using selected columns"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-slate-600" />
                  <span>Export Catalog CSV</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowBulkImageModal(true)}
                className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded text-xs font-semibold flex items-center gap-1.5 border border-emerald-300 shadow-xs transition-colors cursor-pointer"
                title="Bulk upload product photos with auto-match by Name/SKU/Barcode"
              >
                <ImageIcon className="w-3.5 h-3.5 text-emerald-600" />
                <span>Bulk Match Images</span>
              </button>
            </>
          ) : (
            <>
              <button
                onClick={handleDownloadTransferTemplate}
                className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-purple-700 rounded text-xs font-semibold flex items-center gap-1.5 border border-purple-200 shadow-xs transition-colors"
                title="Download Transfer CSV Template"
              >
                <Download className="w-3.5 h-3.5 text-purple-600" />
                <span>Download Transfer CSV Template</span>
              </button>
            </>
          )}
        </div>

        {/* Selectable CSV Column Headers Drawer */}
        {activeTab === 'products' && showColumnSelector && (
          <div className="w-full mb-3 p-3.5 bg-white rounded-xl border border-indigo-200 shadow-xs space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div>
                <div className="font-bold text-slate-900">
                  Customize CSV Template &amp; Export Columns ({selectedCsvColumns.length} of {productColumnSpecs.length} selected)
                </div>
                <div className="text-[11px] text-slate-500">
                  Choose only the column headers needed for your import template or catalog export. Product Name is always required.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedCsvColumns(productColumnSpecs.map((s) => s.key))}
                  className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] cursor-pointer"
                >
                  All Columns
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const essentials = new Set(getEssentialCsvColumnKeys(locations));
                    setSelectedCsvColumns(
                      productColumnSpecs.filter((s) => essentials.has(s.key)).map((s) => s.key)
                    );
                  }}
                  className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-[11px] cursor-pointer"
                  title="Name, Barcode, all Branch Stock_<CODE>, CostPrice, RetailPrice, SourceType, PaymentStatus"
                >
                  Essential Only ({getEssentialCsvColumnKeys(locations).length} Cols)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const multiVarSet = new Set([
                      ...getEssentialCsvColumnKeys(locations),
                      'SupplierName',
                      'Code',
                      'ProductType',
                      'Category',
                      'Color',
                      'Size',
                      'Unit',
                      'MultiVariantEnabled',
                      'ColorSizeVariants',
                    ]);
                    setSelectedCsvColumns(
                      productColumnSpecs
                        .filter((s) => multiVarSet.has(s.key) || s.key.startsWith('Stock_'))
                        .map((s) => s.key)
                    );
                  }}
                  className="px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold text-[11px] cursor-pointer"
                >
                  Multi-Variant Preset
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCsvColumns(['Name'])}
                  className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 font-semibold text-[11px] cursor-pointer"
                >
                  Minimal (Name Only)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-1.5 max-h-56 overflow-y-auto pr-1">
              {productColumnSpecs.map((spec) => {
                const isName = spec.key === 'Name';
                const checked = isName || selectedCsvColumns.includes(spec.key);
                return (
                  <label
                    key={spec.key}
                    className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded border text-[11px] select-none transition-colors ${
                      isName
                        ? 'bg-slate-100 border-slate-300 text-slate-800 cursor-not-allowed font-semibold'
                        : checked
                        ? 'bg-indigo-50/70 border-indigo-300 text-indigo-950 font-medium cursor-pointer'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer'
                    }`}
                    title={spec.description}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isName}
                        onChange={(e) => {
                          if (isName) return;
                          if (e.target.checked) {
                            setSelectedCsvColumns((prev) =>
                              ensureSelectedColumnsIncludeName([...prev, spec.key])
                            );
                          } else {
                            setSelectedCsvColumns((prev) =>
                              ensureSelectedColumnsIncludeName(prev.filter((k) => k !== spec.key))
                            );
                          }
                        }}
                        className="rounded text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className="truncate font-mono">{spec.key}</span>
                    </span>
                    {spec.isEssential && (
                      <span className="text-[9px] font-bold uppercase px-1 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                        Req
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {csvError && (
          <div className="mb-3 p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg flex items-center justify-between text-xs text-rose-800 dark:text-rose-200">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{csvError}</span>
            </div>
            <button
              type="button"
              onClick={() => setCsvError(null)}
              className="text-rose-700 dark:text-rose-300 hover:text-rose-900 font-bold ml-2 cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* Zero-Autofill Rule Assurance Badge */}
        <div className="bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 rounded-lg p-2.5 mb-3 flex items-center justify-between text-xs text-sky-900 dark:text-sky-200">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-sky-200 dark:bg-sky-800 text-sky-950 dark:text-sky-100 font-bold uppercase text-[10px] tracking-wider">
              Strict Rule
            </span>
            <span>
              <strong>Zero-Autofill Guaranteed:</strong> If a field is empty in your CSV, nothing is auto-filled (no dummy category, color, weave, markup, or stock). Only mandatory identifiers (Product Name, SKU/Barcode, Unit) are processed.
            </span>
          </div>
        </div>
      </div>

      {/* Collapsible Heading Specification Guide (100% 1-to-1 with CSV Schema) */}
      {showGuide && (
        <div className="bg-slate-50 border-b border-slate-200 p-4 text-xs text-slate-700 animate-fadeIn">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-indigo-600" />
              <h4 className="font-bold text-slate-900">
                Complete CSV Column Guide —{' '}
                {activeTab === 'products'
                  ? `All ${productColumnSpecs.length} Headers (${productColumnSpecs.filter((c) => !c.isDynamicLocation).length} Core + ${productColumnSpecs.filter((c) => c.isDynamicLocation).length} System Branches)`
                  : `All ${transferColumnSpecs.length} Transfer Headers`}
              </h4>
            </div>
            <span className="text-[11px] text-slate-500">
              Headers are case-insensitive and match 1-to-1 with the downloaded template &amp; catalog export.
            </span>
          </div>

          {activeTab === 'products' ? (
            <div className="space-y-3">
              {/* System Location Short-Code Headers Banner */}
              <div className="bg-white border border-indigo-200 rounded-lg p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="font-bold text-indigo-900 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Active System Location Headers (Receipt Short Codes)</span>
                  </span>
                  <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                    Auto-synced from Settings &rarr; Branch Locations
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {locations.map((loc) => {
                    const shortCode = getLocationReceiptShortCode(loc, locations);
                    return (
                      <div
                        key={loc.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 text-[11px]"
                      >
                        <code className="font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                          Stock_{shortCode}
                        </code>
                        <span className="text-slate-500">&rarr;</span>
                        <span className="font-semibold text-slate-800">{loc.name}</span>
                        <span className="text-[10px] font-mono text-slate-400">({shortCode})</span>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[10.5px] text-slate-500 mt-2">
                  Tip: You can enter stock per branch in <code>Stock_&lt;SHORT&gt;</code> (or just <code>&lt;SHORT&gt;</code>), or put a single total in <code className="font-mono font-semibold text-slate-800">Quantity</code> when importing to your primary location.
                </p>
              </div>

              {/* 1-to-1 Complete Categorized Column Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {(
                  [
                    { id: 'identification', title: '1. Product Identification & Specs' },
                    { id: 'pricing', title: '2. Pricing, Tax & Discounts' },
                    { id: 'stock', title: '3. Quantity & System Branch Stock' },
                    { id: 'sourcing', title: '4. Sourcing & Auto-Accounting' },
                    { id: 'notes_variants', title: '5. Notes & Multi-Price Variants' },
                  ] as const
                ).map((grp) => {
                  const groupCols = productColumnSpecs.filter((c) => c.group === grp.id);
                  return (
                    <div key={grp.id} className="bg-white p-3 rounded-lg border border-slate-200 flex flex-col">
                      <div className="font-bold text-indigo-700 mb-2 flex items-center justify-between">
                        <span>{grp.title}</span>
                        <span className="text-[10px] font-mono bg-indigo-50 text-indigo-700 px-1.5 py-0.2 rounded">
                          {groupCols.length} cols
                        </span>
                      </div>
                      <ul className="space-y-1.5 text-slate-600 text-[11px]">
                        {groupCols.map((col, i) => {
                          const globalIndex = productColumnSpecs.findIndex((s) => s.key === col.key) + 1;
                          return (
                            <li key={col.key} className="leading-snug">
                              <span className="text-[10px] font-mono text-slate-400 mr-1">#{globalIndex}</span>
                              <code
                                className={`px-1 py-0.5 rounded font-mono font-semibold ${
                                  col.isDynamicLocation
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : col.required
                                    ? 'bg-indigo-50 text-indigo-900 border border-indigo-200'
                                    : 'bg-slate-100 text-slate-900'
                                }`}
                              >
                                {col.key}
                              </code>
                              {col.required && (
                                <span className="ml-1 text-[9px] font-bold uppercase text-rose-600">Required</span>
                              )}
                              <span className="ml-1 text-slate-600">: {col.description}</span>
                              {col.aliases && col.aliases.length > 0 && (
                                <span className="block text-[10px] text-slate-400 font-mono pl-5">
                                  Aliases: {col.aliases.slice(0, 5).join(', ')}
                                </span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>

              {/* Cost vs Retail Safety & Bulk Editing Callout */}
              <div className="bg-indigo-50/80 border border-indigo-200 rounded-lg p-3 text-[11px] text-slate-800 grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="bg-white p-2.5 rounded border border-indigo-100 space-y-1">
                  <span className="font-bold text-slate-900 block">Cost Price vs. Sales Price Separation:</span>
                  <p className="text-slate-600">
                    <strong>CostPrice</strong> (mill purchase rate) and <strong>RetailPrice</strong> (POS selling price) are parsed independently and never overwrite each other.
                  </p>
                </div>
                <div className="bg-white p-2.5 rounded border border-indigo-100 space-y-1">
                  <span className="font-bold text-slate-900 block">Bulk Preview Actions:</span>
                  <p className="text-slate-600">
                    Select rows after upload to apply <strong>+30% / +50% / +100% Retail Markup</strong>, normalize Categories/Suppliers/GST slabs, remove invalid rows, or export a clean CSV.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-2">
              <div className="bg-white p-3 rounded-lg border border-slate-200">
                <div className="font-bold text-purple-700 mb-1.5 flex items-center justify-between">
                  <span>Transfer CSV Headers ({transferColumnSpecs.length} Columns)</span>
                </div>
                <ul className="space-y-1.5 text-slate-600 text-[11px]">
                  {transferColumnSpecs.map((col, idx) => (
                    <li key={col.key}>
                      <span className="text-[10px] font-mono text-slate-400 mr-1">#{idx + 1}</span>
                      <code className="bg-slate-100 px-1 py-0.5 rounded font-mono font-semibold text-slate-900">
                        {col.key}
                      </code>
                      {col.required && (
                        <span className="ml-1 text-[9px] font-bold uppercase text-rose-600">Required</span>
                      )}
                      : {col.description}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="bg-white p-3 rounded-lg border border-slate-200 space-y-2">
                <div className="font-bold text-purple-700">System Branch Short Codes & Stock Validation</div>
                <div className="flex flex-wrap gap-1.5">
                  {locations.map((loc) => {
                    const shortCode = getLocationReceiptShortCode(loc, locations);
                    return (
                      <span
                        key={loc.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-50 text-purple-900 border border-purple-200 text-[10px] font-mono font-bold"
                      >
                        {shortCode} <span className="font-sans font-normal text-purple-700">({loc.name})</span>
                      </span>
                    );
                  })}
                </div>
                <div className="text-amber-800 bg-amber-50 p-2 rounded text-[11px]">
                  Use any receipt short code (or full branch name) in <code>FromLocation</code> and <code>ToLocation</code>. Origin branch balance is verified automatically before dispatching.
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Success Notification Result Banner */}
      {importResult && (
        <div className="p-4 bg-emerald-50 border-b border-emerald-200 animate-fadeIn">
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-emerald-600 text-white rounded-lg mt-0.5">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-emerald-950">
                  {importResult.type === 'products'
                    ? `Successfully Imported ${importResult.count} Products (${importResult.totalUnits.toFixed(1)} Units)!`
                    : `Successfully Executed ${importResult.count} Stock Transfers (${importResult.totalUnits.toFixed(1)} Meters)!`}
                </h3>
                <p className="text-xs text-emerald-800 mt-1">
                  {importResult.type === 'products'
                    ? `All products are now available in the Stock Matrix. Generated ${importResult.financialSummary?.totalBills || 0} supplier purchase bills (${currencySymbol}${(importResult.financialSummary?.totalCost ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}). Added ${currencySymbol}${(importResult.financialSummary?.creditPayable ?? 0).toFixed(2)} to accounts payable and posted ${currencySymbol}${(importResult.financialSummary?.immediatePaid ?? 0).toFixed(2)} in cash/bank settlements.`
                    : `Transfers dispatched across ${importResult.transferSummary?.routesCount || 0} location routes. Origin stock has been decremented and manifests logged.`}
                </p>

                <div className="flex items-center gap-2 mt-3">
                  {onNavigateToMatrix && (
                    <button
                      onClick={onNavigateToMatrix}
                      className="px-3 py-1 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded text-xs transition-colors"
                    >
                      View in Stock Matrix
                    </button>
                  )}
                  {onNavigateToTransfers && importResult.type === 'transfers' && (
                    <button
                      onClick={onNavigateToTransfers}
                      className="px-3 py-1 bg-purple-700 hover:bg-purple-800 text-white font-semibold rounded text-xs transition-colors"
                    >
                      View Transfer Manifests
                    </button>
                  )}
                  {importResult.type === 'products' && (
                    <button
                      type="button"
                      onClick={() => setShowBulkImageModal(true)}
                      className="px-3 py-1 bg-indigo-700 hover:bg-indigo-800 text-white font-semibold rounded text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-indigo-200" />
                      <span>Upload Photos for Imported Products</span>
                    </button>
                  )}
                  <button
                    onClick={() => setImportResult(null)}
                    className="px-3 py-1 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 rounded text-xs font-semibold transition-colors"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
            <button
              onClick={() => setImportResult(null)}
              className="text-emerald-600 hover:text-emerald-900"
            >
              <XCircle className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Input / Dropzone Area */}
      <div className="p-4 bg-slate-50/50">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-700">Choose Input Mode:</span>
            <div className="inline-flex rounded-md shadow-2xs">
              <button
                onClick={() => setInputMode('file')}
                className={`px-2.5 py-1 text-xs font-medium rounded-l-md border ${
                  inputMode === 'file'
                    ? 'bg-white text-indigo-700 border-indigo-300 font-bold'
                    : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                }`}
              >
                Upload File (.csv)
              </button>
              <button
                onClick={() => setInputMode('paste')}
                className={`px-2.5 py-1 text-xs font-medium rounded-r-md border-t border-b border-r ${
                  inputMode === 'paste'
                    ? 'bg-white text-indigo-700 border-indigo-300 font-bold'
                    : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                }`}
              >
                Paste CSV / Excel Text
              </button>
            </div>
          </div>

          {activeTab === 'products' && (
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={strictEssentialsValidation}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setStrictEssentialsValidation(next);
                    const sourceCsv = lastRawCsvText || pastedText;
                    if (sourceCsv.trim()) {
                      parseAndValidateProducts(sourceCsv, next);
                    }
                  }}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Require Essentials (Name, Barcode, Stock_Branch, Cost, Retail, Source, Payment)</span>
              </label>
              <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCreateSuppliers}
                  onChange={(e) => setAutoCreateSuppliers(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Auto-register new suppliers if not found</span>
              </label>
            </div>
          )}
        </div>

        {inputMode === 'file' ? (
          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const file = e.dataTransfer.files?.[0];
              if (file) {
                setFileName(file.name);
                const reader = new FileReader();
                reader.onload = (ev) => {
                  const text = ev.target?.result as string;
                  if (activeTab === 'products') {
                    parseAndValidateProducts(text);
                  } else {
                    parseAndValidateTransfers(text);
                  }
                };
                reader.readAsText(file);
              }
            }}
            className="border-2 border-dashed border-slate-300 hover:border-indigo-400 bg-white hover:bg-indigo-50/20 rounded-xl p-6 text-center cursor-pointer transition-all group"
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              accept=".csv,text/csv,application/vnd.ms-excel"
              className="hidden"
            />
            <div className="flex flex-col items-center justify-center">
              <div className="p-3 bg-indigo-50 text-indigo-600 rounded-full group-hover:scale-110 transition-transform mb-2">
                <Upload className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-slate-800">
                {fileName ? (
                  <span className="text-indigo-600 font-bold">Selected: {fileName}</span>
                ) : (
                  <span>Click to choose or drag & drop your CSV file here</span>
                )}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Supports standard comma-separated values (.csv) with header columns
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <textarea
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder={`Paste raw CSV or table copied from Excel / Google Sheets here...\nExample:\nName,Barcode,CostPrice,RetailPrice,SourceType,SupplierName,PaymentStatus\nSample Item,100000000001,45.00,95.00,supplier,Sample Supplier,credit`}
              rows={4}
              className="w-full font-mono text-xs p-3 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={handlePasteProcess}
                disabled={!pastedText.trim()}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold rounded text-xs shadow-xs transition-colors flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Parse & Validate Text</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ------------------------------------------------------------- */}
      {/* PREVIEW: Product Import Rows */}
      {/* ------------------------------------------------------------- */}
      {activeTab === 'products' && parsedProducts.length > 0 && (
        <div className="p-4 border-t border-slate-200">
          {/* Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
            <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Products to Add</div>
              <div className="text-lg font-bold font-mono text-slate-900 mt-0.5">
                {parsedProducts.filter((p) => p.isValid).length} / {parsedProducts.length}
              </div>
              <div className="text-[10px] text-emerald-600 font-medium">
                {parsedProducts.filter((p) => p.isValid).length} ready for import
              </div>
            </div>

            <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Total Volume (Stock)</div>
              <div className="text-lg font-bold font-mono text-indigo-700 mt-0.5">
                {totalProductsMeters.toFixed(1)} <span className="text-xs">meters</span>
              </div>
              <div className="text-[10px] text-slate-500">Across branch locations</div>
            </div>

            <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
              <div className="text-[10px] font-bold text-slate-500 uppercase flex items-center justify-between">
                <span>Supplier Bills Total</span>
                <DollarSign className="w-3 h-3 text-amber-600" />
              </div>
              <div className="text-lg font-bold font-mono text-slate-900 mt-0.5">
                {currencySymbol}{(totalProductsCost ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <div className="text-[10px] text-slate-500">Automated ledger posting</div>
            </div>

            <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Accounts Breakdown</div>
              <div className="text-xs font-semibold text-amber-700 mt-1 flex items-center justify-between">
                <span>Credit (Payable):</span>
                <span className="font-mono">{currencySymbol}{totalCreditPayables.toFixed(2)}</span>
              </div>
              <div className="text-xs font-semibold text-emerald-700 flex items-center justify-between">
                <span>Immediate Paid:</span>
                <span className="font-mono">{currencySymbol}{totalImmediateCashPaid.toFixed(2)}</span>
              </div>
            </div>
          </div>

          {/* Action Bar & Mapped Location Columns Summary */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div className="space-y-1">
              <div className="text-xs text-slate-600">
                Reviewing <span className="font-bold text-slate-900">{parsedProducts.length}</span> rows from{' '}
                <span className="font-mono font-semibold text-indigo-600">{fileName || 'CSV'}</span>.
              </div>
              {detectedLocationCols.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="font-semibold text-emerald-800">Mapped Branch Columns:</span>
                  {detectedLocationCols.map((m) => (
                    <span
                      key={m.header}
                      className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono"
                    >
                      {m.header} &rarr; {m.shortCode} ({m.locName})
                    </span>
                  ))}
                </div>
              ) : (
                <div className="text-[10px] text-amber-700 font-medium">
                  No branch-specific <code>Stock_&lt;SHORT&gt;</code> column detected; using <code>Quantity</code> allocated to {locations[0]?.name || 'Primary Branch'}.
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleClear}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-xs font-semibold flex items-center gap-1 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>

              <button
                onClick={handleExecuteProductsImport}
                disabled={isProcessing || parsedProducts.filter((p) => p.isValid).length === 0}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold rounded-lg text-xs shadow-sm transition-all flex items-center gap-2"
              >
                {isProcessing ? (
                  <span>Processing Accounts & Products...</span>
                ) : (
                  <>
                    <PackageCheck className="w-4 h-4" />
                    <span>Confirm & Add All ({parsedProducts.filter((p) => p.isValid).length} Products)</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* BULK ACTIONS TOOLBAR */}
          <div className="bg-indigo-50/70 border border-indigo-200 rounded-lg p-3 mb-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-indigo-600" />
                <span>Bulk Selection ({selectedProductRowNumbers.length} of {parsedProducts.length} rows):</span>
              </span>

              <button
                type="button"
                onClick={handleSelectAllProducts}
                className="px-2 py-1 bg-white hover:bg-indigo-100 text-indigo-700 border border-indigo-300 rounded text-[11px] font-semibold transition-colors cursor-pointer"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={handleSelectValidProducts}
                className="px-2 py-1 bg-white hover:bg-emerald-100 text-emerald-700 border border-emerald-300 rounded text-[11px] font-semibold transition-colors cursor-pointer"
              >
                Select Valid Only
              </button>
              {selectedProductRowNumbers.length > 0 && (
                <button
                  type="button"
                  onClick={handleDeselectAllProducts}
                  className="px-2 py-1 bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 rounded text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  Clear Selection
                </button>
              )}
            </div>

            {/* Quick Bulk Batch Modification Buttons */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {/* Retail Markup Batch Action */}
              <div className="flex items-center gap-1 bg-white px-2 py-1 rounded border border-indigo-200">
                <Percent className="w-3 h-3 text-indigo-600" />
                <span className="text-[11px] font-medium text-slate-700">Retail Markup:</span>
                <button
                  type="button"
                  onClick={() => handleApplyBulkMarkup(30)}
                  disabled={selectedProductRowNumbers.length === 0}
                  className="px-1.5 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded text-[10px] font-bold disabled:opacity-40 cursor-pointer"
                  title="Set Retail Price = Cost + 30%"
                >
                  +30%
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyBulkMarkup(50)}
                  disabled={selectedProductRowNumbers.length === 0}
                  className="px-1.5 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded text-[10px] font-bold disabled:opacity-40 cursor-pointer"
                  title="Set Retail Price = Cost + 50%"
                >
                  +50%
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyBulkMarkup(100)}
                  disabled={selectedProductRowNumbers.length === 0}
                  className="px-1.5 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded text-[10px] font-bold disabled:opacity-40 cursor-pointer"
                  title="Set Retail Price = Cost + 100% (2x markup)"
                >
                  +100%
                </button>
              </div>

              {/* Set Category */}
              <select
                onChange={(e) => {
                  if (e.target.value) {
                    handleBulkSetCategory(e.target.value as any);
                    e.target.value = '';
                  }
                }}
                disabled={selectedProductRowNumbers.length === 0}
                className="text-[11px] bg-white border border-indigo-200 rounded px-2 py-1 text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-40 cursor-pointer"
              >
                <option value="">Set Category...</option>
                {(storeSettings.customCategories && storeSettings.customCategories.length > 0
                  ? storeSettings.customCategories
                  : ['Silk', 'Cotton', 'Linen', 'Wool', 'Brocade', 'Chiffon', 'Georgette', 'Denim', 'Velvet']
                ).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              {/* Set Supplier */}
              <select
                onChange={(e) => {
                  if (e.target.value) {
                    handleBulkSetSupplier(e.target.value);
                    e.target.value = '';
                  }
                }}
                disabled={selectedProductRowNumbers.length === 0}
                className="text-[11px] bg-white border border-indigo-200 rounded px-2 py-1 text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-40 max-w-[130px] truncate cursor-pointer"
              >
                <option value="">Assign Supplier...</option>
                <option value="own_production">In-House Mill</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>

              {/* Set Tax Slab */}
              <select
                onChange={(e) => {
                  if (e.target.value) {
                    handleBulkSetTax(Number(e.target.value));
                    e.target.value = '';
                  }
                }}
                disabled={selectedProductRowNumbers.length === 0}
                className="text-[11px] bg-white border border-indigo-200 rounded px-2 py-1 text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-40 cursor-pointer"
              >
                <option value="">Set GST Tax...</option>
                <option value="0">0% GST</option>
                <option value="5">5% GST</option>
                <option value="12">12% GST</option>
                <option value="18">18% GST</option>
              </select>

              {/* Remove selected rows */}
              <button
                type="button"
                onClick={handleBulkDeleteSelectedRows}
                disabled={selectedProductRowNumbers.length === 0}
                className="px-2 py-1 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded text-[11px] font-semibold flex items-center gap-1 transition-colors disabled:opacity-40 cursor-pointer"
                title="Remove selected rows from preview"
              >
                <Trash2 className="w-3 h-3 text-rose-500" />
                <span>Remove</span>
              </button>

              {/* Export Cleaned CSV */}
              <button
                type="button"
                onClick={handleExportCleanCsv}
                className="px-2 py-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                title="Download verified and cleaned rows as CSV"
              >
                <Download className="w-3 h-3 text-slate-500" />
                <span>Export Clean CSV</span>
              </button>
            </div>
          </div>

          {/* Missing Essentials Headers Diagnostic + Smart Column Header Groups */}
          {missingEssentialHeaders.length > 0 && (
            <div className="mb-3 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  <strong>Missing Essential Headers in CSV:</strong>{' '}
                  <span className="font-mono">{missingEssentialHeaders.join(', ')}</span>
                </span>
              </div>
              <span className="text-[11px] text-amber-800">
                Required Essentials: Name, Barcode, all Stock_&lt;Branch&gt;, CostPrice, RetailPrice, SourceType, PaymentStatus
              </span>
            </div>
          )}

          {uploadedHeaderGroups.length > 0 && (
            <div className="mb-3 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Smart Header Grouping ({uploadedHeaderGroups.length} Column Groups Detected)</span>
                </div>
                <div className="inline-flex rounded-md border border-slate-300 bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setProductPreviewMode('grouped')}
                    className={`px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                      productPreviewMode === 'grouped'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <LayoutGrid className="w-3 h-3" />
                    <span>Smart Grouped (Barcode &amp; Headers)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductPreviewMode('flat')}
                    className={`px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap border-l border-slate-200 ${
                      productPreviewMode === 'flat'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <List className="w-3 h-3" />
                    <span>Flat CSV Rows</span>
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                {uploadedHeaderGroups.map((grp) => (
                  <div key={grp.id} className="bg-white p-2 rounded border border-slate-200">
                    <div className="text-[10px] font-bold text-indigo-800 uppercase mb-1">
                      {grp.title} ({grp.headers.length})
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {grp.headers.map((hdr) => (
                        <span
                          key={hdr}
                          className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 border border-slate-200 font-mono text-[10px]"
                        >
                          {hdr}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Smart Grouped Temp Product View OR Flat CSV Preview Table */}
          {productPreviewMode === 'grouped' ? (() => {
            const pagedRows = parsedProducts.slice(
              (previewPage - 1) * PREVIEW_PAGE_SIZE,
              previewPage * PREVIEW_PAGE_SIZE
            );
            const barcodeGroups = groupItemsBySharedBarcode<ParsedProductRow>(pagedRows);
            const multiGroupsCount = barcodeGroups.filter((g) => g.isSharedGroup).length;

            return (
              <div className="space-y-3">
                {multiGroupsCount > 0 && (
                  <div className="px-3 py-2 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-indigo-950 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold">
                      <Barcode className="w-4 h-4 text-indigo-600" />
                      <span>
                        Detected {multiGroupsCount} shared barcode group{multiGroupsCount === 1 ? '' : 's'} — grouped below &amp; will auto-group into sliding Web Storefront cards!
                      </span>
                    </div>
                  </div>
                )}

                {barcodeGroups.map((grp) => {
                  const slideIdx = Math.min(groupedSlideByBarcode[grp.groupKey] || 0, Math.max(0, grp.items.length - 1));
                  const activeItem = grp.items[slideIdx];
                  const combinedStock = grp.items.reduce((s, item) => s + (item.totalStock || 0), 0);
                  const combinedCost = grp.items.reduce((s, item) => s + (item.totalCost || 0), 0);

                  return (
                    <div
                      key={grp.groupKey}
                      className={`border rounded-xl overflow-hidden bg-white ${
                        grp.isSharedGroup ? 'border-indigo-300 shadow-xs' : 'border-slate-200'
                      }`}
                    >
                      {grp.isSharedGroup && (
                        <div className="bg-slate-900 text-white px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-indigo-600 text-white font-mono text-[11px] font-bold">
                              <Barcode className="w-3.5 h-3.5" />
                              <span>{grp.barcode}</span>
                            </span>
                            <span className="text-xs font-bold">
                              {grp.items.length} Products Grouped Under Same Barcode
                            </span>
                            <span className="text-[11px] font-mono text-slate-300 tabular-nums">
                              Combined Stock: {combinedStock.toFixed(1)} · Total Cost: {currencySymbol}{combinedCost.toFixed(2)}
                            </span>
                          </div>

                          {/* Sliding Web Card Preview Bar */}
                          {activeItem && (
                            <div className="flex items-center gap-2 bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-700 text-[11px]">
                              <span className="text-slate-400">Web Card Slide:</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setGroupedSlideByBarcode((prev) => ({
                                    ...prev,
                                    [grp.groupKey]: slideIdx === 0 ? grp.items.length - 1 : slideIdx - 1,
                                  }))
                                }
                                className="p-0.5 rounded bg-slate-700 hover:bg-slate-600 text-white cursor-pointer"
                                title="Previous product in barcode group"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                              <span className="font-semibold text-white truncate max-w-[180px]">
                                {slideIdx + 1}/{grp.items.length}: {activeItem.name}
                              </span>
                              <span className="font-mono text-emerald-300 font-bold tabular-nums">
                                {currencySymbol}{activeItem.retailPrice.toFixed(2)}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setGroupedSlideByBarcode((prev) => ({
                                    ...prev,
                                    [grp.groupKey]: (slideIdx + 1) % grp.items.length,
                                  }))
                                }
                                className="p-0.5 rounded bg-slate-700 hover:bg-slate-600 text-white cursor-pointer"
                                title="Next product in barcode group"
                              >
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs text-slate-700">
                          <thead className="bg-slate-100 text-slate-600 font-semibold uppercase text-[10px] border-b border-slate-200">
                            <tr>
                              <th className="py-2 px-2.5 w-8 text-center">
                                <input
                                  type="checkbox"
                                  checked={grp.items.every((it) => selectedProductRowNumbers.includes(it.rowNumber))}
                                  onChange={(e) => {
                                    const rowNums = grp.items.map((it) => it.rowNumber);
                                    if (e.target.checked) {
                                      setSelectedProductRowNumbers((prev) => Array.from(new Set([...prev, ...rowNums])));
                                    } else {
                                      setSelectedProductRowNumbers((prev) => prev.filter((r) => !rowNums.includes(r)));
                                    }
                                  }}
                                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                />
                              </th>
                              <th className="py-2 px-2">#</th>
                              <th className="py-2 px-2.5">1. Product &amp; Barcode</th>
                              <th className="py-2 px-2.5">2. Color, Size &amp; Variants</th>
                              <th className="py-2 px-2.5 text-right">3. Branch Stock</th>
                              <th className="py-2 px-2.5">4. Pricing (Cost / WS / Retail)</th>
                              <th className="py-2 px-2.5">5. Source &amp; Payment</th>
                              <th className="py-2 px-2.5 text-center">Validation</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {grp.items.map((p, itemIdx) => {
                              const isSelected = selectedProductRowNumbers.includes(p.rowNumber);
                              const isActiveSlide = grp.isSharedGroup && itemIdx === slideIdx;
                              return (
                                <tr
                                  key={p.rowNumber}
                                  className={`${
                                    !p.isValid
                                      ? 'bg-rose-50/50'
                                      : isActiveSlide
                                      ? 'bg-indigo-50/60'
                                      : isSelected
                                      ? 'bg-slate-50/70'
                                      : 'hover:bg-slate-50'
                                  }`}
                                >
                                  <td className="py-2.5 px-2.5 text-center">
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={() => handleToggleProductSelect(p.rowNumber)}
                                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                    />
                                  </td>
                                  <td className="py-2.5 px-2 font-mono text-slate-400">{p.rowNumber}</td>
                                  <td className="py-2.5 px-2.5">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-semibold text-slate-900">{p.name || 'Unnamed'}</span>
                                      <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-slate-100 text-slate-700 border border-slate-200">
                                        {p.productType === 'ready_made' ? 'Pieces' : 'Yards'}
                                      </span>
                                      {p.category && (
                                        <span className="px-1.5 py-0.2 rounded text-[9px] bg-indigo-50 text-indigo-700 font-semibold border border-indigo-100">
                                          {p.category}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                                      BAR: <strong className="text-indigo-700">{p.barcode || 'Missing'}</strong> · SKU: {p.code || '—'}
                                    </div>
                                    {p.errors.length > 0 && (
                                      <div className="text-[10px] text-rose-700 font-semibold mt-1">
                                        {p.errors.join(' · ')}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-2.5">
                                    <div className="flex items-center gap-1.5">
                                      {p.colorHex && (
                                        <span
                                          className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                                          style={{ backgroundColor: p.colorHex }}
                                        />
                                      )}
                                      <span className="text-slate-800 font-medium">{p.color || 'Standard'}</span>
                                      {p.size && <span className="font-mono text-slate-500">· {p.size}</span>}
                                    </div>
                                    {p.variants && p.variants.length > 0 && (
                                      <div className="text-[10px] text-indigo-700 font-semibold mt-0.5">
                                        {p.variants.length} embedded color/size variants
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-2.5 text-right">
                                    <div className="font-mono font-bold text-slate-900 tabular-nums">
                                      {p.totalStock} {p.unit}
                                    </div>
                                    <div className="flex flex-wrap justify-end gap-1 mt-0.5">
                                      {locations.map((loc) => {
                                        const qty = p.stockByLocation?.[loc.id] || 0;
                                        return (
                                          <span
                                            key={loc.id}
                                            className={`text-[9.5px] font-mono px-1.5 py-0.2 rounded border tabular-nums ${
                                              qty > 0
                                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 font-semibold'
                                                : 'bg-slate-50 text-slate-400 border-slate-200'
                                            }`}
                                          >
                                            {getLocationReceiptShortCode(loc, locations)}: {qty}
                                          </span>
                                        );
                                      })}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-2.5 font-mono tabular-nums">
                                    <div className="text-slate-600 text-[11px]">
                                      C: <strong className="text-slate-900">{currencySymbol}{p.costPrice.toFixed(2)}</strong>
                                      {p.wholesalePrice > 0 && (
                                        <span className="ml-2">WS: <strong>{currencySymbol}{p.wholesalePrice.toFixed(2)}</strong></span>
                                      )}
                                    </div>
                                    <div className="text-emerald-700 font-bold text-xs">
                                      R: {currencySymbol}{p.retailPrice.toFixed(2)}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-2.5">
                                    <div className="font-semibold text-slate-800">
                                      {p.sourceType === 'own_production'
                                        ? `In-House Mill${p.loomNumber ? ` (${p.loomNumber})` : ''}`
                                        : p.supplierName || 'Supplier (Bill)'}
                                    </div>
                                    <div className="text-[10px] font-mono">
                                      <span
                                        className={
                                          p.paymentStatus === 'paid'
                                            ? 'text-emerald-700 font-bold'
                                            : 'text-amber-700 font-bold'
                                        }
                                      >
                                        {p.paymentStatus.toUpperCase()}
                                      </span>
                                      {p.purchaseBillRef && (
                                        <span className="text-slate-500 ml-1.5">· {p.purchaseBillRef}</span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-2.5 text-center">
                                    {p.isValid ? (
                                      p.warnings.length > 0 ? (
                                        <span
                                          title={p.warnings.join(' | ')}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 cursor-help"
                                        >
                                          <AlertTriangle className="w-3 h-3" /> Ready ({p.warnings.length})
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                                          <Check className="w-3 h-3" /> Ready
                                        </span>
                                      )
                                    ) : (
                                      <span
                                        title={p.errors.join(' | ')}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800 cursor-help"
                                      >
                                        <AlertTriangle className="w-3 h-3" /> Error ({p.errors.length})
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })() : (
          <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-[380px]">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className="bg-slate-100 text-slate-600 font-semibold uppercase text-[10px] sticky top-0 border-b border-slate-200 z-10">
                <tr>
                  <th className="py-2.5 px-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={parsedProducts.length > 0 && selectedProductRowNumbers.length === parsedProducts.length}
                      onChange={(e) => (e.target.checked ? handleSelectAllProducts() : handleDeselectAllProducts())}
                      title={selectedProductRowNumbers.length === parsedProducts.length ? 'Deselect all rows' : 'Select all rows'}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                  </th>
                  <th className="py-2.5 px-2">#</th>
                  <th className="py-2.5 px-3">Product, Barcode & SKU</th>
                  <th className="py-2.5 px-3">Category & Weave</th>
                  <th className="py-2.5 px-3">Sourcing & Supplier</th>
                  <th className="py-2.5 px-3">Bill Ref & Status</th>
                  <th className="py-2.5 px-3">Cost / Retail</th>
                  <th className="py-2.5 px-3">Auto Discount</th>
                  <th className="py-2.5 px-3 text-right">Qty & Unit</th>
                  <th className="py-2.5 px-3 text-right">Bill Value</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {parsedProducts
                  .slice((previewPage - 1) * PREVIEW_PAGE_SIZE, previewPage * PREVIEW_PAGE_SIZE)
                  .map((p) => {
                  const marginPercent = p.costPrice > 0 ? Math.round(((p.retailPrice - p.costPrice) / p.costPrice) * 100) : 0;
                  const isSelected = selectedProductRowNumbers.includes(p.rowNumber);

                  return (
                    <tr
                      key={p.rowNumber}
                      className={`${isSelected ? 'bg-indigo-50/40' : p.isValid ? 'hover:bg-slate-50' : 'bg-rose-50/50'}`}
                    >
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleProductSelect(p.rowNumber)}
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-2 font-mono text-slate-400">{p.rowNumber}</td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-900">{p.name}</span>
                          <span
                            className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wider ${
                              p.productType === 'ready_made'
                                ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                : 'bg-blue-100 text-blue-900 border border-blue-300'
                            }`}
                          >
                            {p.productType === 'ready_made' ? 'Ready-Made' : 'Yards'}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-600 flex flex-wrap items-center gap-2 mt-0.5">
                          <span className="font-bold text-indigo-700">BAR: {p.barcode}</span>
                          <span className="text-slate-400">|</span>
                          <span>SKU: {p.code}</span>
                          <span className="text-slate-400">|</span>
                          <span>{p.color || 'Default'}{p.size ? ` · ${p.size}` : ''} ({p.widthInches}&quot;)</span>
                          {p.allowSingleBarcodeMultiVariant && p.variants && p.variants.length > 0 && (
                            <>
                              <span className="text-slate-400">|</span>
                              <span className="font-semibold text-indigo-700">
                                {p.variants.length} Variant{p.variants.length === 1 ? '' : 's'}
                              </span>
                            </>
                          )}
                          {(p.mfdDate || p.expiryDate) && (
                            <>
                              <span className="text-slate-400">|</span>
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-amber-50 text-amber-900 border border-amber-200 font-semibold">
                                {p.mfdDate ? `MFD: ${p.mfdDate}` : ''}
                                {p.mfdDate && p.expiryDate ? ' · ' : ''}
                                {p.expiryDate ? `EXP: ${p.expiryDate}` : ''}
                              </span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="inline-block px-1.5 py-0.5 rounded text-[10px] bg-indigo-50 text-indigo-700 font-semibold border border-indigo-100">
                          {p.category}
                        </span>
                        <span className="ml-1 text-[11px] text-slate-500">{p.weave}</span>
                      </td>
                      <td className="py-2.5 px-3">
                        {p.sourceType === 'supplier' ? (
                          <div>
                            <div className="font-semibold text-slate-800 flex items-center gap-1">
                              <Building2 className="w-3 h-3 text-slate-400" />
                              <span>{p.supplierName}</span>
                            </div>
                            {p.supplierId ? (
                              <span className="text-[9px] text-emerald-600 font-medium">Linked to Supplier Ledger</span>
                            ) : (
                              <span className="text-[9px] text-amber-600 font-medium">New Supplier (Auto-Register)</span>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-purple-50 text-purple-700 font-medium border border-purple-100">
                            In-House Mill {p.loomNumber ? `(${p.loomNumber})` : ''}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {p.sourceType === 'supplier' ? (
                          <div>
                            <div className="font-mono text-slate-800">{p.purchaseBillRef}</div>
                            {p.paymentStatus === 'paid' ? (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700">
                                <CheckCircle2 className="w-3 h-3" /> Paid ({p.paymentMethod})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-700">
                                <CreditCard className="w-3 h-3" /> Credit (Accounts Payable)
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400">N/A (Own Mill)</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-900">{currencySymbol}{p.costPrice.toFixed(2)}</span>
                          <span className="text-[9px] text-slate-400">cost</span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="font-mono font-bold text-emerald-700">{currencySymbol}{p.retailPrice.toFixed(2)}</span>
                          <span className="text-[9px] text-slate-500">sell</span>
                          <span
                            className={`px-1 py-0.2 rounded text-[9px] font-bold ${
                              p.retailPrice < p.costPrice
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {p.retailPrice < p.costPrice ? 'Loss' : `+${marginPercent}%`}
                          </span>
                        </div>
                        {p.ratesSource === 'separate' && (
                          <div
                            className="text-[9px] text-emerald-700 font-medium flex items-center gap-0.5 mt-0.5"
                            title={`Cost column: "${p.costHeaderMatched || 'Cost'}" | Sell column: "${p.retailHeaderMatched || 'Price'}"`}
                          >
                            <Check className="w-2.5 h-2.5 text-emerald-600" />
                            <span>Distinct CSV Rates</span>
                          </div>
                        )}
                        {p.ratesSource === 'calculated_markup' && (
                          <div className="text-[9px] text-amber-600 font-medium mt-0.5" title="No separate retail price column found in CSV. Applied default +50% markup.">
                            Auto +50% markup
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {p.discountValue && p.discountValue > 0 ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                            <Tag className="w-2.5 h-2.5 text-amber-700" />
                            {p.discountType === 'fixed' ? `${currencySymbol}${p.discountValue.toFixed(2)}` : `${p.discountValue}% OFF`}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">None</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="font-mono font-bold text-slate-900">
                          {p.totalStock} {p.unit}
                        </div>
                        <div className="flex flex-wrap justify-end gap-1 mt-0.5">
                          {locations
                            .filter((loc) => (p.stockByLocation?.[loc.id] || 0) > 0)
                            .map((loc) => (
                              <span
                                key={loc.id}
                                className="text-[9px] font-mono px-1 py-0.2 rounded bg-slate-100 text-slate-700 border border-slate-200"
                                title={loc.name}
                              >
                                {getLocationReceiptShortCode(loc, locations)}: {p.stockByLocation?.[loc.id] || 0}
                              </span>
                            ))}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                        {currencySymbol}{p.totalCost.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {p.isValid ? (
                          p.warnings.length > 0 ? (
                            <div title={p.warnings.join(' | ')}>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 cursor-help">
                                <AlertTriangle className="w-3 h-3" /> Ready ({p.warnings.length})
                              </span>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                              <Check className="w-3 h-3" /> Ready
                            </span>
                          )
                        ) : (
                          <div title={p.errors.join(', ')}>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800 cursor-help">
                              <AlertTriangle className="w-3 h-3" /> Error
                            </span>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}

          {/* Preview Pagination Controls for large CSV files (1000+ rows) */}
          {parsedProducts.length > PREVIEW_PAGE_SIZE && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 text-xs text-slate-600">
              <span>
                Showing rows <strong>{(previewPage - 1) * PREVIEW_PAGE_SIZE + 1}</strong>–
                <strong>{Math.min(previewPage * PREVIEW_PAGE_SIZE, parsedProducts.length)}</strong> of{' '}
                <strong>{parsedProducts.length}</strong> uploaded rows
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={previewPage <= 1}
                  onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold cursor-pointer"
                >
                  Previous
                </button>
                <span className="font-mono font-bold px-2">
                  Page {previewPage} / {Math.ceil(parsedProducts.length / PREVIEW_PAGE_SIZE)}
                </span>
                <button
                  type="button"
                  disabled={previewPage >= Math.ceil(parsedProducts.length / PREVIEW_PAGE_SIZE)}
                  onClick={() =>
                    setPreviewPage((p) => Math.min(Math.ceil(parsedProducts.length / PREVIEW_PAGE_SIZE), p + 1))
                  }
                  className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* PREVIEW: Transfer Import Rows */}
      {/* ------------------------------------------------------------- */}
      {activeTab === 'transfers' && parsedTransfers.length > 0 && (
        <div className="p-4 border-t border-slate-200">
          {/* Summary KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
            <div className="bg-purple-50/50 p-2.5 rounded-lg border border-purple-200">
              <div className="text-[10px] font-bold text-purple-700 uppercase">Transfers to Execute</div>
              <div className="text-lg font-bold font-mono text-purple-950 mt-0.5">
                {parsedTransfers.filter((t) => t.isValid).length} / {parsedTransfers.length} Lines
              </div>
              <div className="text-[10px] text-purple-700 font-medium">Valid items ready for transfer</div>
            </div>

            <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Total Yardage (Meters)</div>
              <div className="text-lg font-bold font-mono text-indigo-700 mt-0.5">
                {totalTransferMeters.toFixed(1)} <span className="text-xs">meters</span>
              </div>
              <div className="text-[10px] text-slate-500">To be moved across branches</div>
            </div>

            <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Dispatch Type</div>
              <div className="text-xs font-semibold text-slate-800 mt-1 flex items-center justify-between">
                <span>In-Transit Manifests:</span>
                <span className="font-mono text-indigo-700 font-bold">
                  {parsedTransfers.filter((t) => t.status === 'in_transit').length} items
                </span>
              </div>
              <div className="text-xs font-semibold text-slate-800 flex items-center justify-between">
                <span>Direct Auto-Received:</span>
                <span className="font-mono text-emerald-700 font-bold">
                  {parsedTransfers.filter((t) => t.status === 'received').length} items
                </span>
              </div>
            </div>
          </div>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div className="text-xs text-slate-600">
              Reviewing <span className="font-bold text-slate-900">{parsedTransfers.length}</span> transfer items from{' '}
              <span className="font-mono font-semibold text-purple-700">{fileName || 'CSV'}</span>.
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleClear}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-xs font-semibold flex items-center gap-1 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>

              <button
                onClick={handleExecuteTransfers}
                disabled={isProcessing || parsedTransfers.filter((t) => t.isValid).length === 0}
                className="px-4 py-2 bg-purple-700 hover:bg-purple-800 disabled:opacity-50 text-white font-bold rounded-lg text-xs shadow-sm transition-all flex items-center gap-2"
              >
                {isProcessing ? (
                  <span>Executing Stock Transfers...</span>
                ) : (
                  <>
                    <ArrowRightLeft className="w-4 h-4" />
                    <span>Execute All Transfers ({parsedTransfers.filter((t) => t.isValid).length} Lines)</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Table Preview */}
          <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-[380px]">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className="bg-slate-100 text-slate-600 font-semibold uppercase text-[10px] sticky top-0 border-b border-slate-200 z-10">
                <tr>
                  <th className="py-2.5 px-3">#</th>
                  <th className="py-2.5 px-3">Transfer Ref</th>
                  <th className="py-2.5 px-3">Origin Branch (From)</th>
                  <th className="py-2.5 px-3">Destination Branch (To)</th>
                  <th className="py-2.5 px-3">Fabric Item</th>
                  <th className="py-2.5 px-3 text-right">Transfer Qty</th>
                  <th className="py-2.5 px-3 text-right">Available at Origin</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-center">Validation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {parsedTransfers.map((t) => (
                  <tr key={t.rowNumber} className={t.isValid ? 'hover:bg-slate-50' : 'bg-rose-50/50'}>
                    <td className="py-2.5 px-3 font-mono text-slate-400">{t.rowNumber}</td>
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{t.transferNumber}</td>
                    <td className="py-2.5 px-3">
                      <span className="font-semibold text-slate-800">{t.fromLocationName}</span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="font-semibold text-slate-800">{t.toLocationName}</span>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{t.fabricName}</div>
                      <div className="text-[10px] font-mono text-slate-500">Ref: {t.fabricCodeOrRollId}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-purple-700">
                      {t.quantityMeters} m
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      <span
                        className={`font-semibold ${
                          t.availableStockAtOrigin >= t.quantityMeters ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {t.availableStockAtOrigin} m
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      {t.status === 'received' ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Direct Auto-Receive
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                          In Transit
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      {t.isValid ? (
                        t.warnings.length > 0 ? (
                          <span
                            title={t.warnings.join(', ')}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 cursor-help"
                          >
                            <AlertTriangle className="w-3 h-3" /> Stock Alert
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                            <Check className="w-3 h-3" /> Valid
                          </span>
                        )
                      ) : (
                        <span
                          title={t.errors.join(', ')}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800 cursor-help"
                        >
                          <XCircle className="w-3 h-3" /> Error
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bulk Product Image Matching & Uploader Modal */}
      <BulkImageManagerModal
        isOpen={showBulkImageModal}
        onClose={() => setShowBulkImageModal(false)}
      />
    </div>
  );
};
