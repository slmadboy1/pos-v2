import {
  StoreSettings,
  CartItem,
  Location,
  VendorReturn,
  AdditionalDiscountConfig,
  ReceiptPartKey,
  ReceiptFontWeightLevel,
  ReceiptPartPreference,
} from '../types';
import { getCurrencySymbol } from './currencyUtils';
import {
  resolveFontFamilyCss,
  getOrgNameFontInlineCssString,
  sanitizeFontDataUrl,
  sanitizeFontFamilyName,
  sanitizeFontFormat,
} from './customFontManager';
import { extractCleanBranchCode } from './invoiceNumberUtils';
import { safeImageSrc } from './imageUtils';
import { formatLiveReceiptDateTime, resolveReceiptFontSizes } from './liveDateTime';
import { VendorLedgerStatement } from './vendorLedgerUtils';
import { buildAdaptiveDocumentCss, resolveDocumentPaperProfile } from './documentPaperUtils';

export const RECEIPT_WEIGHT_MAP: Record<ReceiptFontWeightLevel, string> = {
  normal: '400',
  medium: '500',
  bold: '700',
  extra_bold: '900',
};

/**
 * Returns visibility and CSS font-weight for any granular receipt part,
 * honoring settings.receiptPartStyles overrides and falling back to general preferences.
 */
export function getPartStyle(
  settings: StoreSettings,
  key: ReceiptPartKey,
  defaultVisible = true,
  defaultWeight: ReceiptFontWeightLevel = 'bold',
  branchPartStyles?: Partial<Record<ReceiptPartKey, ReceiptPartPreference>>
): { visible: boolean; weight: string; level: ReceiptFontWeightLevel } {
  // 1. Check branch-specific style override first
  const branchCustom = branchPartStyles?.[key];
  if (branchCustom && branchCustom.visible !== undefined) {
    const level = branchCustom.fontWeight || defaultWeight;
    return {
      visible: branchCustom.visible,
      weight: RECEIPT_WEIGHT_MAP[level] || '700',
      level,
    };
  }

  // 2. Invoice Header & Columns configuration is the primary source of truth for visibility
  const hdr = settings.invoiceHeader;
  let headerVisibility: boolean | undefined = undefined;

  switch (key) {
    case 'storeName':
      if (hdr?.showBusinessName !== undefined) headerVisibility = hdr.showBusinessName;
      break;
    case 'storeTagline':
      if (hdr?.showTagline !== undefined) headerVisibility = hdr.showTagline;
      break;
    case 'storeAddress':
      if (hdr?.showBranchAddress !== undefined) headerVisibility = hdr.showBranchAddress;
      break;
    case 'storeContact':
      if (hdr?.showPhone !== undefined || hdr?.showEmail !== undefined) {
        headerVisibility = (hdr?.showPhone ?? true) || (hdr?.showEmail ?? true);
      }
      break;
    case 'storeGstin':
      if (hdr?.showGstin !== undefined) headerVisibility = hdr.showGstin;
      break;
    case 'receiptTitle':
      if (hdr?.invoiceTitle !== undefined) headerVisibility = Boolean(hdr.invoiceTitle?.trim());
      break;
    case 'welcomeMessage':
      if (hdr?.customWelcomeMessage !== undefined) headerVisibility = Boolean(hdr.customWelcomeMessage?.trim());
      break;
    case 'counterAndCashier':
      if (hdr?.showTerminalOrCounter !== undefined || hdr?.showCashierName !== undefined) {
        headerVisibility = (hdr?.showTerminalOrCounter ?? true) || (hdr?.showCashierName ?? true);
      }
      break;
    case 'customerDetails':
      if (hdr?.showCustomerDetails !== undefined) headerVisibility = hdr.showCustomerDetails;
      break;
    case 'customerTaxId':
      if (hdr?.showCustomerGstin !== undefined) headerVisibility = hdr.showCustomerGstin;
      break;
    case 'returnPolicy':
      if (hdr?.showReturnPolicyNote !== undefined) headerVisibility = hdr.showReturnPolicyNote;
      break;
    case 'thankYouNote':
      if (hdr?.thankYouMessage !== undefined) headerVisibility = Boolean(hdr.thankYouMessage?.trim());
      break;
    case 'itemNames':
      if (settings.receiptColumns?.showName !== undefined) headerVisibility = settings.receiptColumns.showName;
      break;
    case 'itemCodes':
      if (settings.receiptColumns?.showCode !== undefined) headerVisibility = settings.receiptColumns.showCode;
      break;
    case 'itemQuantities':
      if (settings.receiptColumns?.showQty !== undefined) headerVisibility = settings.receiptColumns.showQty;
      break;
    case 'itemRates':
      if (settings.receiptColumns?.showRate !== undefined) headerVisibility = settings.receiptColumns.showRate;
      break;
    case 'itemDiscounts':
      if (settings.receiptColumns?.showDiscount !== undefined) headerVisibility = settings.receiptColumns.showDiscount;
      break;
    case 'itemNetTotals':
      if (settings.receiptColumns?.showNetTotal !== undefined) headerVisibility = settings.receiptColumns.showNetTotal;
      break;
    case 'taxBreakup':
      if (settings.showTaxBreakupOnReceipt !== undefined) headerVisibility = settings.showTaxBreakupOnReceipt;
      break;
  }

  // 3. Font weight level from granular styles or defaults
  const custom = settings.receiptPartStyles?.[key];
  const level = custom?.fontWeight || defaultWeight;
  const visible = headerVisibility !== undefined ? headerVisibility : (custom?.visible ?? defaultVisible);

  return {
    visible,
    weight: RECEIPT_WEIGHT_MAP[level] || '700',
    level,
  };
}


export interface ReceiptPrintData {
  invoiceNumber: string;
  date: string;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  customerGstin?: string;
  items: CartItem[];
  subtotal: number;
  taxTotal: number;
  isTaxEnabled?: boolean;
  grandTotal: number;
  discountTotal?: number;
  loyaltyDiscount?: number;
  itemDiscountsTotal?: number;
  additionalDiscount?: AdditionalDiscountConfig;
  paymentMethod?: string;
  paymentBreakdown?: Record<string, number>;
  notes?: string;
  customNotes?: string;
  cashierName?: string;
  headerTitleOverride?: string;
  totalPaidAmount?: number;
  balanceGiven?: number;
  returnedInvoiceRef?: string;
  creditDueDate?: string;
  customerCreditLimit?: number;
  customerOutstandingBalance?: number;
  appliedReturnVouchers?: Array<{
    voucherId: string;
    voucherNumber: string;
    redeemedAmount: number;
    originLocationId: string;
    originLocationName: string;
  }>;
  returnVoucherCreditUsed?: number;
  paperSizeOverride?: '80mm' | '58mm' | 'a4';
}

/**
 * Generates clean, printer-optimized HTML matching the store's paper size preference
 * (80mm thermal, 58mm thermal, or A4 standard) with customizable invoice headers,
 * typography bolding, tax slabs, barcode, and tear-off rule.
 */
export function generateReceiptHtml(
  data: ReceiptPrintData,
  settings: StoreSettings,
  location: Location
): string {
  // Branch-specific settings override (distributed branch-wise)
  const bSettings = location?.branchSettings?.useCustomReceiptProfile ? location.branchSettings : undefined;

  const paperProfile = resolveDocumentPaperProfile(settings, 'posReceipt', location, {
    paperSizeOverride: data.paperSizeOverride,
  });
  const is58mm = paperProfile.is58mm;
  const isA4 = paperProfile.isA4 || paperProfile.isA5;

  const widthMm = paperProfile.containerWidthCss;
  const fontSize = `${paperProfile.baseFontSizePx}px`;
  const pageSize = paperProfile.pageCssSize;
  const currency = getCurrencySymbol(settings);

  // Invoice Header Customization Config (with branch overrides)
  const hdr = settings.invoiceHeader;
  const invoiceTitle = data.headerTitleOverride || bSettings?.branchReceiptTitle || hdr?.invoiceTitle || 'TAX INVOICE';

  // Brand Name: ALWAYS the enterprise brand name (never overridden by branch name)
  const brandNameText = settings.businessName?.trim() || settings.posHeading?.trim() || 'ROYAL SILK MILLS';

  // Branch Name: ALWAYS formatted as the sub-heading
  const branchNameText =
    bSettings?.branchDisplayName?.trim() ||
    location?.name?.trim() ||
    '';

  // Custom Tagline / Slogan
  const taglineText = hdr?.subTitle?.trim() || settings.tagline?.trim() || '';

  // Whether branch sub-heading is distinct from brand name
  const showBranchSub = Boolean(
    branchNameText && branchNameText.toLowerCase() !== brandNameText.toLowerCase()
  );
  const storeAddressText =
    bSettings?.branchAddress?.trim() ||
    settings.address?.trim() ||
    location?.address?.trim() ||
    '';
  const storePhoneText =
    bSettings?.branchPhone?.trim() ||
    settings.phone?.trim() ||
    location?.phone?.trim() ||
    '';
  const storeEmailText =
    bSettings?.branchEmail?.trim() ||
    settings.email?.trim() ||
    location?.email?.trim() ||
    '';
  const storeTaxIdText =
    bSettings?.branchTaxNumber?.trim() ||
    settings.gstinTaxId?.trim() ||
    location?.taxNumber?.trim() ||
    '';
  const returnPolicyText = bSettings?.branchReturnPolicyNote || hdr?.returnPolicyNote || settings.termsAndConditions || '';
  const welcomeMsg = bSettings?.branchWelcomeMessage || hdr?.customWelcomeMessage || '';
  const thankYouMsg = bSettings?.branchThankYouMessage || hdr?.thankYouMessage || '*** THANK YOU FOR VISITING ***';

  const headerLine1 = hdr?.headerLine1 || '';
  const headerLine2 = hdr?.headerLine2 || '';
  const websiteOrSocial = hdr?.websiteOrSocial || '';
  const headerAlign = hdr?.headerAlignment || 'center';
  const borderStyle =
    hdr?.headerBorderBottom === 'double'
      ? 'border-bottom: 3px double #000;'
      : hdr?.headerBorderBottom === 'solid'
      ? 'border-bottom: 1px solid #000;'
      : hdr?.headerBorderBottom === 'none'
      ? 'border-bottom: none;'
      : 'border-bottom: 1px dashed #000;';

  const showLogo = (hdr ? hdr.showLogo : settings.showLogoOnReceipt) !== false;
  const showBizName = (hdr ? hdr.showBusinessName : true) !== false;
  const showTagline = (hdr ? hdr.showTagline : true) !== false;
  const showAddress = (hdr ? hdr.showBranchAddress : true) !== false;
  const showPhone = (hdr ? hdr.showPhone : true) !== false;
  const showEmail = (hdr ? hdr.showEmail : true) !== false;
  const showGstin = (hdr ? hdr.showGstin : true) !== false;
  const showCashier = (hdr ? hdr.showCashierName : true) !== false;
  const showTerminal = (hdr ? hdr.showTerminalOrCounter : true) !== false;
  const showCustomer = (hdr ? hdr.showCustomerDetails : true) !== false;
  const showCustGstin = (hdr ? hdr.showCustomerGstin : true) !== false;
  const showPolicy = (hdr ? hdr.showReturnPolicyNote : true) !== false;
  const invNumberLabel = hdr?.invoiceNumberLabel || 'Bill No';
  const dateLabel = hdr?.dateLabel || 'Date';

  // Granular Part-by-Part Visibility & Font-Weight Styles (honoring branch overrides)
  const branchPartStyles = bSettings?.branchReceiptPartStyles;
  const stStoreName = getPartStyle(settings, 'storeName', true, 'extra_bold', branchPartStyles);
  const stStoreTagline = getPartStyle(settings, 'storeTagline', true, 'normal', branchPartStyles);
  const stStoreAddress = getPartStyle(settings, 'storeAddress', true, 'bold', branchPartStyles);
  const stStoreContact = getPartStyle(settings, 'storeContact', true, 'bold', branchPartStyles);
  const stStoreGstin = getPartStyle(settings, 'storeGstin', true, 'extra_bold', branchPartStyles);
  const stReceiptTitle = getPartStyle(settings, 'receiptTitle', true, 'extra_bold', branchPartStyles);
  const stWelcomeMessage = getPartStyle(settings, 'welcomeMessage', true, 'bold', branchPartStyles);
  const stInvNumber = getPartStyle(settings, 'invoiceNumber', true, 'extra_bold', branchPartStyles);
  const stInvDate = getPartStyle(settings, 'invoiceDate', true, 'extra_bold', branchPartStyles);
  const stCounterAndCashier = getPartStyle(settings, 'counterAndCashier', true, 'bold', branchPartStyles);
  const stPaymentMethod = getPartStyle(settings, 'paymentMethod', true, 'extra_bold', branchPartStyles);
  const stCustomerDetails = getPartStyle(settings, 'customerDetails', true, 'extra_bold', branchPartStyles);
  const stCustomerTaxId = getPartStyle(settings, 'customerTaxId', true, 'bold', branchPartStyles);
  const stTableHeaders = getPartStyle(settings, 'tableHeaders', true, 'extra_bold', branchPartStyles);
  const stItemNames = getPartStyle(settings, 'itemNames', true, 'extra_bold', branchPartStyles);
  const stItemCodes = getPartStyle(settings, 'itemCodes', true, 'bold', branchPartStyles);
  const stItemQuantities = getPartStyle(settings, 'itemQuantities', true, 'bold', branchPartStyles);
  const stItemRates = getPartStyle(settings, 'itemRates', true, 'bold', branchPartStyles);
  const stItemDiscounts = getPartStyle(settings, 'itemDiscounts', true, 'extra_bold', branchPartStyles);
  const stItemNetTotals = getPartStyle(settings, 'itemNetTotals', true, 'extra_bold', branchPartStyles);
  const stSubtotalRow = getPartStyle(settings, 'subtotalRow', true, 'bold', branchPartStyles);
  const stItemDiscountSummary = getPartStyle(settings, 'itemDiscountSummary', true, 'bold', branchPartStyles);
  const stBillDiscountRow = getPartStyle(settings, 'billDiscountRow', true, 'bold', branchPartStyles);
  const stTotalSavedRow = getPartStyle(settings, 'totalSavedRow', true, 'extra_bold', branchPartStyles);
  const stTotalSavedBadge = getPartStyle(settings, 'totalSavedBadge', true, 'extra_bold', branchPartStyles);
  const stTaxBreakup = getPartStyle(settings, 'taxBreakup', true, 'bold', branchPartStyles);
  const stGrandTotal = getPartStyle(settings, 'grandTotal', true, 'extra_bold', branchPartStyles);
  const stPaidAndChange = getPartStyle(settings, 'paidAndChange', true, 'extra_bold', branchPartStyles);
  const stBarcodeQr = getPartStyle(settings, 'barcodeQr', true, 'bold', branchPartStyles);
  const stReturnPolicy = getPartStyle(settings, 'returnPolicy', true, 'bold', branchPartStyles);
  const stThankYouNote = getPartStyle(settings, 'thankYouNote', true, 'bold', branchPartStyles);

  const baseFontWeight = RECEIPT_WEIGHT_MAP[bSettings?.branchFontWeight || settings.receiptFontWeight || 'bold'] || '700';
  const isHighContrast = !!settings.receiptHighContrastThermal;
  const realignColumns = settings.receiptRealignColumnsOnExtraVisibility !== false;

  // Custom Typography & Font Upload Engine for Store & Branch Names
  const orgFont = bSettings?.branchReceiptOrgNameFont || hdr?.orgNameFont || settings.receiptOrgNameFont;
  const branchFont = bSettings?.branchNameFont || hdr?.branchNameFont || settings.receiptBranchNameFont;
  const titleFont = hdr?.receiptTitleFont || settings.receiptTitleFont;

  const orgFontCss = resolveFontFamilyCss(orgFont?.fontFamily, settings.customReceiptFonts, "'Playfair Display', Georgia, 'Times New Roman', serif");
  const orgFontSize = orgFont?.fontSizePercent ? `${orgFont.fontSizePercent}%` : '130%';
  const orgFontWeight = orgFont?.fontWeight ? RECEIPT_WEIGHT_MAP[orgFont.fontWeight] || orgFont.fontWeight : stStoreName.weight;
  const orgLetterSpacing = orgFont?.letterSpacing || '0.5px';
  const orgTextTransform = orgFont?.textTransform || 'uppercase';
  const orgFontStyle = orgFont?.fontStyle || 'normal';

  const branchFontCss = resolveFontFamilyCss(branchFont?.fontFamily, settings.customReceiptFonts, "'Outfit', -apple-system, BlinkMacSystemFont, sans-serif");
  const branchFontSize = branchFont?.fontSizePercent ? `${branchFont.fontSizePercent}%` : '85%';
  const branchFontWeight = branchFont?.fontWeight ? RECEIPT_WEIGHT_MAP[branchFont.fontWeight] || branchFont.fontWeight : stStoreTagline.weight;
  const branchLetterSpacing = branchFont?.letterSpacing || '0px';
  const branchTextTransform = branchFont?.textTransform || 'none';
  const branchFontStyle = branchFont?.fontStyle || 'italic';

  const titleFontCss = resolveFontFamilyCss(titleFont?.fontFamily, settings.customReceiptFonts, "'Cinzel', 'Times New Roman', serif");
  const titleFontSize = titleFont?.fontSizePercent ? `${titleFont.fontSizePercent}%` : '110%';
  const titleFontWeight = titleFont?.fontWeight ? RECEIPT_WEIGHT_MAP[titleFont.fontWeight] || titleFont.fontWeight : stReceiptTitle.weight;
  const titleLetterSpacing = titleFont?.letterSpacing || '1px';

  // Customizable Receipt Table Columns (Name, Code, Qty, Rate, Discount, Tax, Total, Net - honoring branch overrides)
  const cols = bSettings?.branchReceiptColumns || settings.receiptColumns || {
    showName: true,
    showCode: true,
    showQty: true,
    showRate: true,
    showDiscount: true,
    showTax: false,
    showGrossTotal: false,
    showNetTotal: true,
  };

  // Strictly check if tax is actively applied to this bill
  const isTaxActiveOnBill = settings.isTaxEnabled !== false && data.isTaxEnabled !== false && (data.taxTotal ?? 0) > 0;
  const showTaxCol = Boolean(cols.showTax && isTaxActiveOnBill && stTaxBreakup.visible);

  // Compute Active Columns with mathematical proportions and alignment
  interface ActiveReceiptCol {
    key: string;
    header: string;
    compactHeader: string;
    align: 'left' | 'center' | 'right';
    weight: number;
    widthPercent?: number;
  }

  const activeCols: ActiveReceiptCol[] = [];
  if (cols.showName && stItemNames.visible) {
    activeCols.push({ key: 'name', header: 'ITEM', compactHeader: 'ITEM', align: 'left', weight: is58mm ? 30 : 32 });
  }
  // Dedicated Code column (allocated if enabled and enough width on 80mm or <= 3 columns on 58mm)
  const dedicatedCodeCol = Boolean(cols.showCode && stItemCodes.visible && (!is58mm || activeCols.length <= 3));
  if (dedicatedCodeCol) {
    activeCols.push({ key: 'code', header: 'CODE', compactHeader: 'CODE', align: 'left', weight: is58mm ? 13 : 13 });
  }
  if (cols.showQty && stItemQuantities.visible) {
    activeCols.push({ key: 'qty', header: 'QTY', compactHeader: 'QTY', align: 'center', weight: is58mm ? 11 : 12 });
  }
  if (cols.showRate && stItemRates.visible) {
    activeCols.push({ key: 'rate', header: 'RATE', compactHeader: 'RATE', align: 'right', weight: is58mm ? 17 : 16 });
  }
  if (cols.showDiscount && stItemDiscounts.visible) {
    activeCols.push({ key: 'discount', header: 'DISC', compactHeader: 'DISC', align: 'right', weight: is58mm ? 16 : 15 });
  }
  if (showTaxCol) {
    activeCols.push({ key: 'tax', header: 'TAX', compactHeader: 'TAX', align: 'right', weight: 11 });
  }
  if (cols.showGrossTotal) {
    activeCols.push({ key: 'gross', header: 'TOTAL', compactHeader: 'GROSS', align: 'right', weight: 15 });
  }
  if (cols.showNetTotal && stItemNetTotals.visible) {
    activeCols.push({ key: 'net', header: 'NET', compactHeader: 'NET', align: 'right', weight: is58mm ? 21 : 19 });
  }

  // Calculate percentage widths for guaranteed alignment across headers and rows
  const totalWeight = activeCols.reduce((sum, c) => sum + c.weight, 0);
  let runningWidth = 0;
  activeCols.forEach((c, idx) => {
    if (idx === activeCols.length - 1) {
      c.widthPercent = Math.max(8, 100 - runningWidth);
    } else {
      const w = Math.round((c.weight / totalWeight) * 100);
      c.widthPercent = w;
      runningWidth += w;
    }
  });

  const numCols = activeCols.length;
  const resolvedPaperToken: '80mm' | '58mm' | 'a4' = paperProfile.is58mm
    ? '58mm'
    : paperProfile.isA4 || paperProfile.isA5
    ? 'a4'
    : '80mm';
  const resolvedFontSizes = resolveReceiptFontSizes(settings, location, resolvedPaperToken, numCols);
  const receiptFontSize = `${resolvedFontSizes.basePx}px`;
  const tableFontSize = `${resolvedFontSizes.tablePx}px`;
  const metaFontSize = `${resolvedFontSizes.metaPx}px`;
  const totalsFontSize = `${resolvedFontSizes.totalsPx}px`;

  const colGroupHtml = `<colgroup>${activeCols.map((c) => `<col style="width: ${c.widthPercent}%;" />`).join('')}</colgroup>`;

  // Build Table Header HTML based on enabled columns with guaranteed wrapping and zero overflow
  const tableHeadersHtml = stTableHeaders.visible
    ? `
      <tr style="border-bottom: 2px solid #000; font-size: ${is58mm ? '82%' : '88%'};">
        ${activeCols
          .map(
            (c) =>
              `<th style="text-align: ${c.align}; padding: 3px 1.5px; font-weight: ${stTableHeaders.weight}; max-width: 0; width: ${c.widthPercent}%; overflow: hidden; vertical-align: bottom; box-sizing: border-box; border-bottom: 2px solid #000; color: #000;">
                <div style="width: 100%; overflow: hidden; word-break: break-all; overflow-wrap: anywhere; white-space: normal; line-height: 1.15;">${
                  is58mm || activeCols.length > 5 ? c.compactHeader : c.header
                }</div>
              </th>`
          )
          .join('')}
      </tr>
    `
    : '';

  // Calculate returns summary
  const hasReturns = data.items.some((it) => it.isReturn);
  const soldItemsGross = data.items
    .filter((it) => !it.isReturn)
    .reduce((sum, it) => {
      const p = it.unitPrice ?? (it as any).price ?? it.fabric?.retailPrice ?? 0;
      return sum + (it.quantity || 1) * p;
    }, 0);
  const returnedItemsTotal = data.items
    .filter((it) => it.isReturn)
    .reduce((sum, it) => {
      const p = it.unitPrice ?? (it as any).price ?? it.fabric?.retailPrice ?? 0;
      return sum + (it.quantity || 1) * p;
    }, 0);

  // Calculate total discounts & savings across items and bill-level discounts
  const itemDiscountsSum = data.items.reduce((sum, it) => {
    if (it.isReturn) return sum;
    const p = it.unitPrice ?? (it as any).price ?? it.fabric?.retailPrice ?? 0;
    const lineGross = (it.quantity || 1) * p;
    const itemDisc = it.discountType === 'fixed'
      ? Math.min(lineGross, it.discountAmount || 0)
      : lineGross * ((it.discountPercent || 0) / 100);
    const addlDisc = it.allocatedAdditionalDiscount || 0;
    return sum + itemDisc + addlDisc;
  }, 0);

  const totalDiscount = Math.max(
    data.discountTotal ?? 0,
    (data.itemDiscountsTotal ?? 0) + (data.additionalDiscount?.amount ?? 0),
    itemDiscountsSum
  );
  const showSavingsSection = stTotalSavedBadge.visible && totalDiscount > 0;
  const savingsPercent =
    data.subtotal && data.subtotal > 0
      ? Math.min(99, Math.round((totalDiscount / (data.subtotal + totalDiscount)) * 100))
      : 0;

  // Item rows with strict bounded column cells, word-wrapping, and zero horizontal overflow
  const itemRowsHtml = data.items
    .map((it) => {
      const isReturn = Boolean(it.isReturn);
      const unitPrice = it.unitPrice ?? (it as any).price ?? it.fabric?.retailPrice ?? 0;
      const lineGross = (it.quantity || 1) * unitPrice;
      const itemDisc = isReturn
        ? 0
        : it.discountType === 'fixed'
        ? Math.min(lineGross, it.discountAmount || 0)
        : lineGross * ((it.discountPercent || 0) / 100);
      const addlDisc = isReturn ? 0 : (it.allocatedAdditionalDiscount || 0);
      const totalDisc = Math.min(lineGross, itemDisc + addlDisc);
      const net = isReturn ? -lineGross : Math.max(0, lineGross - totalDisc);

      // Subline details if individual qty/rate columns are disabled
      const showInlineDetails = !cols.showQty || !cols.showRate;
      const showInlineCode = cols.showCode && stItemCodes.visible && !dedicatedCodeCol;

      return `
        <tr style="border-bottom: 1px dashed #000;">
          ${activeCols
            .map((c) => {
              if (c.key === 'name') {
                return `<td style="padding: 3px 1.5px; text-align: left; vertical-align: top; max-width: 0; width: ${c.widthPercent}%; overflow: hidden; box-sizing: border-box; color: #000;">
                  <div style="width: 100%; overflow: hidden; word-break: break-word; overflow-wrap: anywhere; white-space: normal; box-sizing: border-box; line-height: 1.25;">
                    ${
                      isReturn
                        ? `<span style="font-weight: 900; font-size: 80%; display: inline-block; margin-right: 2px;">[RETURN] </span>`
                        : ''
                    }
                    <span style="font-weight: ${stItemNames.weight}; font-size: 100%; line-height: 1.25; word-break: break-word; overflow-wrap: anywhere;">${escapeHtml(it.fabric?.name || 'Item')}</span>
                    ${showInlineCode ? `<div style="font-size: 80%; font-family: monospace; font-weight: ${stItemCodes.weight}; word-break: break-all;">[${escapeHtml(it.fabric?.code || 'FAB')}]</div>` : ''}
                    ${it.returnSourceInvoice ? `<div style="font-size: 78%; font-weight: 700; word-break: break-word;">(From #${escapeHtml(it.returnSourceInvoice)})</div>` : ''}
                    ${it.isCrossBranchReturn && it.returnOriginLocationName ? `<div style="font-size: 76%; font-weight: 800; margin-top: 1px; word-break: break-word;">[RESTOCK: ${escapeHtml(it.returnOriginLocationName)}]</div>` : ''}
                    ${it.returnReason ? `<div style="font-size: 75%; font-style: italic; word-break: break-word;">${escapeHtml(it.returnReason)}</div>` : ''}
                    ${it.selectedPriceVariantLabel ? `<div style="font-size: 78%; font-weight: 700; word-break: break-word;">🏷️ ${escapeHtml(it.selectedPriceVariantLabel)}</div>` : ''}
                    ${(it.selectedVariantColor || it.selectedVariantSize) ? `<div style="font-size: 76%; font-weight: 700; word-break: break-word;">[${escapeHtml([it.selectedVariantColor, it.selectedVariantSize].filter(Boolean).join(' / '))}]</div>` : ''}
                    ${showInlineDetails ? `<div style="font-size: 80%; word-break: break-word; font-weight: 600;">${isReturn ? 'Ret' : 'Sold'}: ${it.quantity || 1}${it.fabric?.unit === 'pieces' ? 'p' : 'm'} @ ${currency}${unitPrice.toFixed(2)}</div>` : ''}
                    ${
                      !isReturn && !cols.showDiscount && totalDisc > 0
                        ? `<div style="font-size: 78%; font-weight: 700; word-break: break-word;">Disc: -${currency}${totalDisc.toFixed(2)}</div>`
                        : ''
                    }
                  </div>
                </td>`;
              }
              if (c.key === 'code') {
                return `<td style="padding: 3px 1.5px; text-align: left; vertical-align: top; max-width: 0; width: ${c.widthPercent}%; overflow: hidden; box-sizing: border-box; color: #000;">
                  <div style="width: 100%; overflow: hidden; font-family: monospace; font-size: 85%; word-break: break-all; overflow-wrap: anywhere; white-space: normal; font-weight: ${stItemCodes.weight}; box-sizing: border-box; line-height: 1.2;">
                    ${escapeHtml(it.fabric?.code || 'FAB')}
                  </div>
                </td>`;
              }
              if (c.key === 'qty') {
                return `<td style="padding: 3px 1.5px; text-align: center; vertical-align: top; max-width: 0; width: ${c.widthPercent}%; overflow: hidden; box-sizing: border-box; color: #000;">
                  <div style="width: 100%; overflow: hidden; word-break: break-word; overflow-wrap: anywhere; white-space: normal; font-size: 92%; font-weight: ${stItemQuantities.weight}; box-sizing: border-box; line-height: 1.2;">
                    <div>${it.quantity || 1}</div>
                    <div style="font-size: 78%; font-weight: 600; line-height: 1;">${it.fabric?.unit === 'pieces' ? 'pcs' : 'm'}</div>
                  </div>
                </td>`;
              }
              if (c.key === 'rate') {
                return `<td style="padding: 3px 1.5px; text-align: right; vertical-align: top; max-width: 0; width: ${c.widthPercent}%; overflow: hidden; box-sizing: border-box; color: #000;">
                  <div style="width: 100%; overflow: hidden; word-break: break-all; overflow-wrap: anywhere; white-space: normal; font-size: 92%; font-weight: ${stItemRates.weight}; box-sizing: border-box; line-height: 1.2;">
                    ${isA4 ? `<span style="font-size: 80%;">${currency}</span>` : `<div style="font-size: 78%; line-height: 1; font-weight: 700;">${currency}</div>`}
                    <div style="word-break: break-all; overflow-wrap: anywhere;">${unitPrice.toFixed(2)}</div>
                  </div>
                </td>`;
              }
              if (c.key === 'discount') {
                return `<td style="padding: 3px 1.5px; text-align: right; vertical-align: top; max-width: 0; width: ${c.widthPercent}%; overflow: hidden; box-sizing: border-box; color: #000;">
                  <div style="width: 100%; overflow: hidden; word-break: break-all; overflow-wrap: anywhere; white-space: normal; font-size: 90%; font-weight: ${stItemDiscounts.weight}; box-sizing: border-box; line-height: 1.2;">
                    ${!isReturn && totalDisc > 0 ? (
                      isA4
                        ? `<span style="font-size: 80%; font-weight: 700;">-${currency}</span><span>${totalDisc.toFixed(2)}</span>`
                        : `<div style="font-size: 78%; line-height: 1; font-weight: 700;">-${currency}</div><div style="word-break: break-all; overflow-wrap: anywhere;">${totalDisc.toFixed(2)}</div>`
                    ) : '-'}
                  </div>
                </td>`;
              }
              if (c.key === 'tax') {
                return `<td style="padding: 3px 1.5px; text-align: right; vertical-align: top; max-width: 0; width: ${c.widthPercent}%; overflow: hidden; box-sizing: border-box; color: #000;">
                  <div style="width: 100%; overflow: hidden; word-break: break-word; overflow-wrap: anywhere; white-space: normal; font-size: 90%; font-weight: ${stTaxBreakup.weight}; box-sizing: border-box; line-height: 1.2;">
                    ${isReturn ? '-' : `${it.taxRatePercent || 0}%`}
                  </div>
                </td>`;
              }
              if (c.key === 'gross') {
                return `<td style="padding: 3px 1.5px; text-align: right; vertical-align: top; max-width: 0; width: ${c.widthPercent}%; overflow: hidden; box-sizing: border-box; color: #000;">
                  <div style="width: 100%; overflow: hidden; word-break: break-all; overflow-wrap: anywhere; white-space: normal; font-size: 92%; font-weight: ${stItemRates.weight}; box-sizing: border-box; line-height: 1.2;">
                    ${isA4
                      ? `<span style="font-size: 80%;">${isReturn ? '-' : ''}${currency}</span><span>${lineGross.toFixed(2)}</span>`
                      : `<div style="font-size: 78%; line-height: 1; font-weight: 700;">${isReturn ? '-' : ''}${currency}</div><div style="word-break: break-all; overflow-wrap: anywhere;">${lineGross.toFixed(2)}</div>`
                    }
                  </div>
                </td>`;
              }
              if (c.key === 'net') {
                return `<td style="padding: 3px 1.5px; text-align: right; vertical-align: top; max-width: 0; width: ${c.widthPercent}%; overflow: hidden; box-sizing: border-box; color: #000;">
                  <div style="width: 100%; overflow: hidden; word-break: break-all; overflow-wrap: anywhere; white-space: normal; font-weight: ${stItemNetTotals.weight}; font-size: 94%; box-sizing: border-box; line-height: 1.2;">
                    ${isA4
                      ? `<span style="font-size: 80%;">${isReturn ? '-' : ''}${currency}</span><span>${(isReturn ? lineGross : net).toFixed(2)}</span>`
                      : `<div style="font-size: 78%; line-height: 1; font-weight: 800;">${isReturn ? '-' : ''}${currency}</div><div style="word-break: break-all; overflow-wrap: anywhere;">${(isReturn ? lineGross : net).toFixed(2)}</div>`
                    }
                  </div>
                </td>`;
              }
              return '';
            })
            .join('')}
        </tr>
      `;
    })
    .join('');

  // Tax breakdown if enabled
  let taxTableHtml = '';
  if (stTaxBreakup.visible && settings.showTaxBreakupOnReceipt && settings.isTaxEnabled !== false && (data.taxTotal ?? 0) > 0) {
    taxTableHtml = `
      <div style="margin-top: 8px; padding-top: 4px; border-top: 1px dashed #000; font-size: 85%; font-weight: ${stTaxBreakup.weight}; color: #000;">
        <div style="display: flex; justify-content: space-between;">
          <span>Taxable Value:</span>
          <span>${currency}${(data.subtotal ?? 0).toFixed(2)}</span>
        </div>
        <div style="display: flex; justify-content: space-between;">
          <span>GST / Sales Tax (${settings.defaultTaxRatePercent}%):</span>
          <span>${currency}${(data.taxTotal ?? 0).toFixed(2)}</span>
        </div>
      </div>
    `;
  }

  // Logo if available and enabled (omit empty strings cleanly)
  const safeLogoUrl = safeImageSrc(settings.printerLogoUrl);
  const logoHtml =
    showLogo && safeLogoUrl
      ? `<div style="text-align: ${headerAlign}; margin-bottom: 8px;">
          <img src="${escapeHtml(safeLogoUrl)}" style="max-width: 140px; max-height: 60px; object-fit: contain; filter: grayscale(100%) contrast(180%);" alt="Store Logo" />
        </div>`
      : '';

  // Barcode / QR placeholder
  const barcodeSvg = stBarcodeQr.visible
    ? `
      <div style="text-align: center; margin-top: 10px; padding-top: 6px; border-top: 1px dashed #000; color: #000;">
        <div style="display: inline-block; font-family: monospace; letter-spacing: 2px; font-weight: ${stBarcodeQr.weight}; font-size: 13px; margin-bottom: 2px;">
          ||| | |||| || ||||| | ||| |||| |
        </div>
        <div style="font-size: 9px; font-family: monospace; color: #000; font-weight: 700;">* ${escapeHtml(data.invoiceNumber)} *</div>
      </div>
    `
    : '';

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>Receipt - ${escapeHtml(data.invoiceNumber)}</title>
        <link rel="preconnect" href="https://fonts.googleapis.com">
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
        <link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@600;700;800;900&family=Courier+Prime:ital,wght@0,400;0,700;1,400&family=Great+Vibes&family=Outfit:wght@400;500;600;700;800&family=Playfair+Display:ital,wght@0,500;0,600;0,700;0,800;0,900;1,600&family=Plus+Jakarta+Sans:ital,wght@0,400;0,500;0,600;0,700;0,800;1,500&display=swap" rel="stylesheet">
        <style>
          /* User-Uploaded Custom Receipt Fonts (Base64 embedded for 100% offline print reliability) */
          ${(settings.customReceiptFonts || [])
            .map((f) => {
              const safeUrl = sanitizeFontDataUrl(f?.dataUrl);
              const safeFamily = sanitizeFontFamilyName(f?.family);
              if (!safeUrl || !safeFamily) return '';
              return `
            @font-face {
              font-family: '${safeFamily}';
              src: url('${safeUrl}') format('${sanitizeFontFormat(f?.format)}');
              font-weight: normal;
              font-style: normal;
              font-display: swap;
            }`;
            })
            .filter(Boolean)
            .join('\n')}

          @page {
            size: ${pageSize};
            margin: 0mm;
          }
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body {
            font-family: 'Courier New', Courier, monospace, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            font-size: ${receiptFontSize};
            font-weight: ${baseFontWeight};
            line-height: 1.35;
            color: #000000 !important;
            background: #ffffff !important;
            padding: ${isA4 ? '12mm' : '3mm 2mm 15mm 2mm'};
            width: ${widthMm};
            margin: 0 auto;
            text-rendering: geometricPrecision;
            -webkit-font-smoothing: antialiased;
          }
          .text-center { text-align: center; }
          .text-left { text-align: left; }
          .text-right { text-align: right; }
          .bold { font-weight: bold; }
          .divider { ${borderStyle} margin: 6px 0; border-color: #000 !important; }
          .double-divider { border-bottom: 2px solid #000 !important; margin: 6px 0; }
          table { width: 100%; border-collapse: collapse; table-layout: fixed; }
          th, td {
            box-sizing: border-box;
            max-width: 0;
            overflow: hidden;
            word-break: break-word;
            overflow-wrap: anywhere;
            white-space: normal;
            vertical-align: top;
            color: #000 !important;
          }
          .tear-line {
            border-top: 2px dashed #000 !important;
            margin-top: 12px;
            padding-top: 4px;
            font-size: 80%;
            text-align: center;
            color: #000 !important;
            font-weight: 700;
          }
          .invoice-badge {
            display: inline-block;
            border: 2px solid #000 !important;
            padding: 2px 8px;
            font-size: 110%;
            font-weight: 900;
            letter-spacing: 1px;
            margin-bottom: 6px;
            text-transform: uppercase;
            color: #000 !important;
          }
          @media print {
            *, *:before, *:after {
              color: #000000 !important;
              background: transparent !important;
              text-shadow: none !important;
              box-shadow: none !important;
              filter: none !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            body {
              width: 100% !important;
              padding: ${isA4 ? '10mm' : '2mm 1mm'} !important;
              color: #000000 !important;
              background: #ffffff !important;
              font-weight: 700 !important;
            }
            .no-print { display: none !important; }
            table, th, td, tr, div, span, p, strong, b, u, i {
              color: #000000 !important;
            }
            th, td {
              border-color: #000000 !important;
            }
            .divider, .double-divider, .tear-line {
              border-color: #000000 !important;
            }
          }
        </style>
      </head>
      <body>
        ${logoHtml}

        <div style="text-align: ${headerAlign}; color: #000;">
          ${
            stReceiptTitle.visible && invoiceTitle
              ? `<div style="text-align: ${headerAlign};"><span class="invoice-badge" style="font-family: ${titleFontCss}; font-size: ${titleFontSize}; font-weight: ${titleFontWeight}; letter-spacing: ${titleLetterSpacing};">${escapeHtml(invoiceTitle)}</span></div>`
              : ''
          }

          ${
            stWelcomeMessage.visible && welcomeMsg
              ? `<div style="font-size: 85%; font-weight: ${stWelcomeMessage.weight}; letter-spacing: 0.5px; margin-bottom: 3px; color: #000;">${escapeHtml(welcomeMsg)}</div>`
              : ''
          }

          ${
            showBizName && stStoreName.visible && brandNameText
              ? `<div style="font-family: ${orgFontCss}; font-size: ${orgFontSize}; font-weight: ${orgFontWeight}; letter-spacing: ${orgLetterSpacing}; text-transform: ${orgTextTransform}; font-style: ${orgFontStyle}; line-height: 1.15; margin-bottom: 2px; color: #000;">
                  ${escapeHtml(brandNameText)}
                </div>`
              : ''
          }

          ${
            showBranchSub
              ? `<div style="font-family: ${branchFontCss}; font-size: ${branchFontSize}; font-weight: ${branchFontWeight}; letter-spacing: ${branchLetterSpacing}; text-transform: ${branchTextTransform}; font-style: ${branchFontStyle}; margin-top: 1px; color: #000;">
                  ${escapeHtml(branchNameText)}
                </div>`
              : ''
          }

          ${
            showTagline && stStoreTagline.visible && taglineText && taglineText.toLowerCase() !== branchNameText.toLowerCase()
              ? `<div style="font-size: 80%; font-style: italic; font-weight: 500; margin-top: 1px; color: #111;">${escapeHtml(taglineText)}</div>`
              : ''
          }

          ${
            showAddress && stStoreAddress.visible && storeAddressText
              ? `<div style="font-size: 85%; font-weight: ${stStoreAddress.weight}; margin-top: 2px; color: #000;">${escapeHtml(storeAddressText)}</div>`
              : ''
          }

          ${
            (showGstin && stStoreGstin.visible && storeTaxIdText) || (showPhone && stStoreContact.visible && storePhoneText)
              ? `<div style="font-size: 85%; color: #000;">
                  ${showGstin && stStoreGstin.visible && storeTaxIdText ? `<span>Tax ID: <strong style="font-weight: ${stStoreGstin.weight};">${escapeHtml(storeTaxIdText)}</strong></span>` : ''}
                  ${showPhone && stStoreContact.visible && storePhoneText ? `<span style="${showGstin && stStoreGstin.visible && storeTaxIdText ? 'margin-left: 6px; ' : ''}font-weight: ${stStoreContact.weight};">Ph: ${escapeHtml(storePhoneText)}</span>` : ''}
                </div>`
              : ''
          }

          ${
            showEmail && stStoreContact.visible && storeEmailText
              ? `<div style="font-size: 80%; font-weight: ${stStoreContact.weight}; color: #000;">Email: ${escapeHtml(storeEmailText)}</div>`
              : ''
          }

          ${
            headerLine1
              ? `<div style="font-size: 78%; font-weight: 700; margin-top: 1px; color: #000;">${escapeHtml(headerLine1)}</div>`
              : ''
          }
          ${
            headerLine2
              ? `<div style="font-size: 78%; font-weight: 700; color: #000;">${escapeHtml(headerLine2)}</div>`
              : ''
          }
          ${
            websiteOrSocial
              ? `<div style="font-size: 78%; font-family: monospace; font-weight: 700; color: #000;">${escapeHtml(websiteOrSocial)}</div>`
              : ''
          }
        </div>

        <div class="divider"></div>

        ${
          stInvNumber.visible || stInvDate.visible
            ? `<div style="display: flex; justify-content: space-between; font-size: ${metaFontSize}; color: #000;">
                ${stInvNumber.visible ? `<span>${escapeHtml(invNumberLabel)}: <strong style="font-weight: ${stInvNumber.weight};">${escapeHtml(data.invoiceNumber)}</strong></span>` : '<span></span>'}
                ${stInvDate.visible ? `<span>${escapeHtml(dateLabel)}: <span style="font-weight: ${stInvDate.weight};">${escapeHtml(formatLiveReceiptDateTime(data.date || new Date()))}</span></span>` : '<span></span>'}
              </div>`
            : ''
        }

        ${
          stCounterAndCashier.visible || stPaymentMethod.visible
            ? `<div style="display: flex; justify-content: space-between; font-size: ${metaFontSize}; color: #000;">
                ${stCounterAndCashier.visible && showTerminal ? `<span style="font-weight: ${stCounterAndCashier.weight};">Terminal: ${escapeHtml(location.name)}</span>` : `<span></span>`}
                ${stPaymentMethod.visible ? `<span>Pay: <strong style="font-weight: ${stPaymentMethod.weight};">${escapeHtml((data.paymentMethod || 'CASH').toUpperCase())}</strong></span>` : '<span></span>'}
              </div>`
            : ''
        }

        ${
          stCounterAndCashier.visible && showCashier && data.cashierName
            ? `<div style="font-size: ${metaFontSize}; color: #000;">Cashier: <strong style="font-weight: ${stCounterAndCashier.weight};">${escapeHtml(data.cashierName)}</strong></div>`
            : ''
        }

        ${
          stCustomerDetails.visible && showCustomer
            ? `<div style="font-size: ${metaFontSize}; margin-top: 2px; color: #000;">
                Customer: <strong style="font-weight: ${stCustomerDetails.weight};">${escapeHtml(data.customerName || 'Walk-in Retail')}</strong>
                ${data.customerPhone ? `(${escapeHtml(data.customerPhone)})` : ''}
                ${stCustomerTaxId.visible && showCustGstin && data.customerGstin ? `<div style="font-size: 85%; font-family: monospace; font-weight: ${stCustomerTaxId.weight};">Buyer Tax ID: ${escapeHtml(data.customerGstin)}</div>` : ''}
              </div>`
            : ''
        }

        <div class="divider"></div>

        <table style="width: 100%; table-layout: fixed; border-collapse: collapse; font-size: ${tableFontSize}; line-height: 1.2; word-break: break-word; overflow-wrap: anywhere;">
          ${colGroupHtml}
          ${tableHeadersHtml ? `<thead>${tableHeadersHtml}</thead>` : ''}
          <tbody>
            ${itemRowsHtml}
          </tbody>
        </table>

        <div class="divider"></div>

        ${
          stSubtotalRow.visible
            ? hasReturns
              ? `
              <div style="display: flex; justify-content: space-between; font-size: 90%; color: #000;">
                <span>Gross Sales:</span>
                <span>${currency}${soldItemsGross.toFixed(2)}</span>
              </div>
              <div style="display: flex; justify-content: space-between; font-size: 90%; color: #000; font-weight: 800;">
                <span>Returned Goods Deducted:</span>
                <span>-${currency}${returnedItemsTotal.toFixed(2)}</span>
              </div>
              <div style="display: flex; justify-content: space-between; font-size: 92%; font-weight: ${stSubtotalRow.weight}; border-top: 1px dashed #000; padding-top: 2px; color: #000;">
                <span>Net Subtotal:</span>
                <span>${currency}${(soldItemsGross - returnedItemsTotal).toFixed(2)}</span>
              </div>
              `
              : `
              <div style="display: flex; justify-content: space-between; font-size: 95%; font-weight: ${stSubtotalRow.weight}; color: #000;">
                <span>Subtotal:</span>
                <span>${currency}${(data.subtotal ?? 0).toFixed(2)}</span>
              </div>
              `
            : ''
        }

        ${
          totalDiscount > 0
            ? `
            ${
              stItemDiscountSummary.visible && ((data.itemDiscountsTotal ?? 0) > 0 || (itemDiscountsSum > 0 && data.additionalDiscount))
                ? `<div style="display: flex; justify-content: space-between; font-size: 90%; font-weight: ${stItemDiscountSummary.weight}; color: #000;">
                    <span>Item Level Discounts:</span>
                    <span>-${currency}${((data.itemDiscountsTotal ?? 0) || itemDiscountsSum).toFixed(2)}</span>
                  </div>`
                : ''
            }
            ${
              stBillDiscountRow.visible && data.additionalDiscount && (data.additionalDiscount.amount || 0) > 0
                ? `<div style="display: flex; justify-content: space-between; font-size: 90%; font-weight: ${stBillDiscountRow.weight}; color: #000;">
                    <span>Addl. Bill Discount (${data.additionalDiscount.type === 'percent' ? data.additionalDiscount.value + '%' : 'Fixed'}):</span>
                    <span>-${currency}${(data.additionalDiscount.amount || 0).toFixed(2)}</span>
                  </div>`
                : ''
            }
            ${
              stTotalSavedRow.visible
                ? `<div style="display: flex; justify-content: space-between; font-size: 95%; font-weight: ${stTotalSavedRow.weight}; color: #000;">
                    <span>Total Saved (Discounts):</span>
                    <span>-${currency}${totalDiscount.toFixed(2)}</span>
                  </div>`
                : ''
            }
            `
            : ''
        }

        ${
          showSavingsSection
            ? `
            <div style="margin: 6px 0; padding: 4px 6px; border: 1.5px dashed #000; text-align: center; font-weight: ${stTotalSavedBadge.weight}; font-size: 104%; background: #fff; color: #000;">
              ★ TOTAL SAVED ON BILL: ${currency}${totalDiscount.toFixed(2)} ★
              ${
                savingsPercent > 0
                  ? `<div style="font-size: 78%; font-weight: 700; margin-top: 1px; color: #000;">(You saved ${savingsPercent}% on this purchase)</div>`
                  : ''
              }
            </div>
            `
            : ''
        }

        ${
          stTaxBreakup.visible && isTaxActiveOnBill
            ? `
            <div style="display: flex; justify-content: space-between; font-size: 95%; font-weight: ${stTaxBreakup.weight}; color: #000;">
              <span>Tax / GST:</span>
              <span>${currency}${(data.taxTotal ?? 0).toFixed(2)}</span>
            </div>
            `
            : ''
        }

        ${
          stGrandTotal.visible
            ? `
            <div class="double-divider"></div>
            <div style="display: flex; justify-content: space-between; font-size: ${totalsFontSize}; font-weight: ${stGrandTotal.weight}; color: #000;">
              <span>TOTAL:</span>
              <span>${currency}${(data.grandTotal ?? 0).toFixed(2)}</span>
            </div>
            `
            : '<div class="divider"></div>'
        }

        ${
          (data.returnVoucherCreditUsed ?? 0) > 0
            ? `
            <div style="margin-top: 4px; padding: 4px 6px; border: 1.5px dashed #000; font-size: 90%; color: #000;">
              <div style="display: flex; justify-content: space-between; font-weight: 800;">
                <span>RETURN VOUCHER CREDIT APPLIED:</span>
                <span>-${currency}${(data.returnVoucherCreditUsed ?? 0).toFixed(2)}</span>
              </div>
              ${
                (data.appliedReturnVouchers || [])
                  .map(
                    (rv) => `<div style="font-size: 80%; display: flex; justify-content: space-between;">
                      <span>Voucher #${escapeHtml(rv.voucherNumber)} (${escapeHtml(rv.originLocationName)})</span>
                      <span>-${currency}${Number(rv.redeemedAmount || 0).toFixed(2)}</span>
                    </div>`
                  )
                  .join('')
              }
            </div>
            `
            : ''
        }

        ${
          stPaidAndChange.visible && (data.totalPaidAmount !== undefined || data.balanceGiven !== undefined)
            ? `
            <div style="margin-top: 4px; padding-top: 4px; border-top: 1px dashed #000; font-size: 95%; color: #000;">
              <div style="display: flex; justify-content: space-between; font-weight: ${stPaidAndChange.weight}; color: #000;">
                <span>TOTAL PAID / TENDERED:</span>
                <span>${currency}${(data.totalPaidAmount ?? data.grandTotal).toFixed(2)}</span>
              </div>
              <div style="display: flex; justify-content: space-between; font-weight: ${stPaidAndChange.weight}; color: #000;">
                <span>BALANCE GIVEN (CHANGE):</span>
                <span>${currency}${(data.balanceGiven ?? 0).toFixed(2)}</span>
              </div>
            </div>
            `
            : ''
        }

        ${
          data.returnedInvoiceRef
            ? `
            <div style="margin-top: 6px; padding: 5px 6px; border: 2px dashed #000; font-size: 85%; font-weight: 800; text-align: center; background: #fff; color: #000;">
              ✦ LINKED PREVIOUS BILL REF: <u>#${escapeHtml(data.returnedInvoiceRef)}</u> ✦
              <div style="font-size: 75%; font-weight: 700; margin-top: 1px;">(Original Sale / Return Exchange Clearance)</div>
            </div>
            `
            : ''
        }

        ${
          (data.customNotes || (data.notes && !data.notes.includes('POS Terminal Sale') && !data.notes.includes('Draft POS Receipt')))
            ? `
            <div style="margin-top: 6px; padding: 5px 6px; border: 1.5px dashed #000; font-size: 85%; background: #fff; color: #000; word-break: break-word; overflow-wrap: anywhere;">
              <div style="font-weight: 900; text-transform: uppercase; font-size: 90%; margin-bottom: 2px;">📝 BILL NOTES / REMARKS:</div>
              <div style="font-weight: 700; line-height: 1.35;">${escapeHtml(data.customNotes || data.notes)}</div>
            </div>
            `
            : ''
        }

        ${
          data.items.some((it) => it.isReturn && it.isCrossBranchReturn)
            ? `
            <div style="margin-top: 6px; padding: 5px 6px; border: 1.5px dashed #000; font-size: 82%; font-weight: 800; text-align: center; background: #fff; color: #000;">
              ✦ CROSS-BRANCH EXCHANGE & RESTOCK VOUCHER ✦<br/>
              <span style="font-size: 86%; font-weight: 700;">Goods restocked into ${escapeHtml(location.name)} inventory. Inter-branch accounting clearance recorded.</span>
            </div>
            `
            : ''
        }

        ${
          (data.paymentMethod || '').toLowerCase() === 'credit' || data.creditDueDate
            ? `
            <div style="margin-top: 6px; padding: 6px; border: 2px solid #000; font-size: 85%; text-align: left; background: #fff; color: #000;">
              <div style="font-weight: 900; text-transform: uppercase; font-size: 95%;">★ STORE CREDIT SALE ★</div>
              ${data.creditDueDate ? `<div style="margin-top: 2px; font-weight: 800;">CASH RETURN DUE DATE: <span style="text-decoration: underline;">${escapeHtml(data.creditDueDate)}</span></div>` : ''}
              ${data.customerCreditLimit ? `<div>Account Credit Limit: ${currency}${data.customerCreditLimit.toFixed(2)}</div>` : ''}
              ${data.customerOutstandingBalance !== undefined ? `<div>Current Outstanding: ${currency}${data.customerOutstandingBalance.toFixed(2)}</div>` : ''}
            </div>
            `
            : ''
        }

        ${taxTableHtml}

        ${barcodeSvg}

        ${
          stReturnPolicy.visible && showPolicy && returnPolicyText
            ? `<div style="margin-top: 10px; font-size: 75%; color: #000; border-top: 1px dashed #000; padding-top: 4px; white-space: pre-line; line-height: 1.3; font-weight: ${stReturnPolicy.weight};">
                ${escapeHtml(returnPolicyText)}
              </div>`
            : ''
        }

        ${
          stThankYouNote.visible
            ? `<div class="tear-line" style="font-weight: ${stThankYouNote.weight};">
                ${escapeHtml(thankYouMsg)}
              </div>`
            : ''
        }
      </body>
    </html>
  `;
}

/**
 * Generates an official Return To Vendor (RTV) / Purchase Return & Debit Note Voucher
 */
export function generateDebitNoteHtml(
  rtv: VendorReturn,
  settings: StoreSettings,
  location: Location
): string {
  const currency = getCurrencySymbol(settings);
  const reasonLabels: Record<string, string> = {
    manufacturing_defect: 'Manufacturing Defect (Broken Warp/Weave)',
    color_bleeding: 'Color Fastness / Dye Bleed Failure',
    damaged_in_transit: 'Damaged in Freight / Crushed Bolt',
    off_spec_gsm_width: 'Off-Spec GSM / Width Mismatch',
    excess_unsold_stock: 'Unsold Consignment / Buyback Return',
    wrong_item_supplied: 'Wrong SKU / Incorrect Quality Supplied',
    other: 'General Commercial Return',
  };

  const itemRows = rtv.items
    .map(
      (it, idx) => `
    <tr style="border-bottom: 1px solid #ddd;">
      <td style="padding: 8px; text-align: center; font-mono;">${idx + 1}</td>
      <td style="padding: 8px;">
        <strong>${escapeHtml(it.fabricName)}</strong>
        <div style="font-size: 11px; color: #555; font-family: monospace;">SKU: ${escapeHtml(it.fabricCode)} • Category: ${escapeHtml(it.category)}</div>
        ${it.reasonNotes ? `<div style="font-size: 11px; color: #b91c1c; margin-top: 2px;">Note: ${escapeHtml(it.reasonNotes)}</div>` : ''}
      </td>
      <td style="padding: 8px; font-size: 11px; color: #333;">
        <span style="display: inline-block; padding: 2px 6px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 4px; color: #991b1b; font-weight: 600;">
          ${escapeHtml(reasonLabels[it.returnReason] || it.returnReason)}
        </span>
      </td>
      <td style="padding: 8px; text-align: right; font-weight: bold; font-mono;">
        ${it.metersOrUnits} ${it.unit || 'm'}
      </td>
      <td style="padding: 8px; text-align: right; font-mono;">
        ${currency}${Number(it.costPrice || 0).toFixed(2)}
      </td>
      <td style="padding: 8px; text-align: right; font-weight: bold; font-mono;">
        ${currency}${Number(it.totalDebitAmount || 0).toFixed(2)}
      </td>
    </tr>
  `
    )
    .join('');

  const opsPaper = resolveDocumentPaperProfile(settings, 'operations', location);

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8" />
      <title>Debit Note - ${escapeHtml(rtv.debitNoteNumber)}</title>
      <style>
        @page {
          size: ${opsPaper.pageCssSize};
          margin: ${opsPaper.pageMarginCss};
        }
        body {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
          color: #1e293b;
          background: #fff;
          margin: 0;
          padding: 15px;
          font-size: 12px;
          line-height: 1.4;
        }
        .header-box {
          border-bottom: 2px solid #0f172a;
          padding-bottom: 12px;
          margin-bottom: 14px;
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
        }
        .badge-dn {
          background: #dc2626;
          color: #fff;
          font-weight: 900;
          font-size: 13px;
          padding: 4px 12px;
          border-radius: 4px;
          letter-spacing: 1px;
          text-transform: uppercase;
          display: inline-block;
        }
        .meta-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 16px;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          padding: 12px;
          border-radius: 6px;
          margin-bottom: 16px;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 16px;
        }
        th {
          background: #0f172a;
          color: #fff;
          text-align: left;
          padding: 8px;
          font-size: 11px;
          text-transform: uppercase;
        }
        .total-box {
          margin-left: auto;
          width: 280px;
          border: 1px solid #cbd5e1;
          background: #f8fafc;
          border-radius: 6px;
          padding: 10px 14px;
        }
        .sign-row {
          margin-top: 40px;
          display: flex;
          justify-content: space-between;
          padding-top: 20px;
        }
        .sign-col {
          text-align: center;
          width: 200px;
          border-top: 1px solid #64748b;
          padding-top: 4px;
          font-size: 11px;
          font-weight: bold;
        }
        @media print {
          .no-print,
          .no-print * {
            display: none !important;
            visibility: hidden !important;
          }
        }
        ${buildAdaptiveDocumentCss(opsPaper)}
      </style>
    </head>
    <body>
      <div class="header-box">
        <div>
          <span class="badge-dn">DEBIT NOTE / GOODS RETURN VOUCHER</span>
          <h2 style="margin: 6px 0 2px 0; font-size: 18px; color: #0f172a; ${getOrgNameFontInlineCssString(settings)}">
            ${escapeHtml(settings.businessName?.trim() || location.name || 'ROYAL SILK MILLS')}
          </h2>
          <div style="font-size: 11px; color: #475569;">
            ${escapeHtml(settings.address?.trim() || location.address || '')}${settings.phone?.trim() || location.phone ? ` • Ph: ${escapeHtml(settings.phone?.trim() || location.phone || '')}` : ''}
          </div>
          <div style="font-size: 11px; font-weight: bold; color: #334155;">
            TAX ID: ${escapeHtml(settings.gstinTaxId?.trim() || location.taxNumber || '')}
          </div>
        </div>
        <div style="text-align: right;">
          <div style="font-family: monospace; font-size: 15px; font-weight: 900; color: #dc2626;">
            ${escapeHtml(rtv.debitNoteNumber)}
          </div>
          <div style="font-size: 11px; color: #64748b;">RTV Ref: ${escapeHtml(rtv.returnNumber)}</div>
          <div style="font-size: 11px; font-weight: 600; margin-top: 4px;">DATE: ${escapeHtml(rtv.date)}</div>
          <div style="font-size: 11px; color: #475569;">Origin: ${escapeHtml(rtv.locationName || location.name)}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div style="font-size: 10px; font-weight: bold; color: #64748b; text-transform: uppercase;">DEBITED TO SUPPLIER / WEAVING MILL:</div>
          <div style="font-size: 14px; font-weight: 800; color: #0f172a; margin-top: 2px;">${escapeHtml(rtv.supplierName)}</div>
          ${rtv.purchaseOrderId ? `<div style="font-size: 11px; color: #475569;">Against PO #: <strong>${escapeHtml(rtv.purchaseOrderId)}</strong></div>` : ''}
          ${rtv.originalBillNumber ? `<div style="font-size: 11px; color: #475569;">Original Bill #: <strong>${escapeHtml(rtv.originalBillNumber)}</strong></div>` : ''}
          <div style="font-size: 11px; color: #059669; font-weight: 600; margin-top: 4px;">
            Settlement: ${rtv.settlementType === 'debit_note_payable_deduction' ? 'Deduction from Pending Account Payable' : rtv.settlementType === 'bank_refund' ? 'Bank Remittance Refund Requested' : 'Replacement Fabric Stock'}
          </div>
        </div>
        <div>
          <div style="font-size: 10px; font-weight: bold; color: #64748b; text-transform: uppercase;">DISPATCH & LOGISTICS INFO:</div>
          <div style="font-size: 11px; margin-top: 2px;">Transporter: <strong>${escapeHtml(rtv.transporterName || 'Direct Mill Representative / Hand Delivery')}</strong></div>
          <div style="font-size: 11px;">LR / Docket No: <strong>${escapeHtml(rtv.trackingOrDocketNumber || 'N/A')}</strong></div>
          <div style="font-size: 11px; color: #64748b; margin-top: 4px;">Prepared By: ${escapeHtml(rtv.createdBy || 'Store Manager')}</div>
          ${rtv.notes ? `<div style="font-size: 11px; color: #334155; margin-top: 2px; font-style: italic;">Remarks: ${escapeHtml(rtv.notes)}</div>` : ''}
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th style="width: 35px; text-align: center;">#</th>
            <th>FABRIC PARTICULARS & SKU</th>
            <th>DEFECT / REASON</th>
            <th style="text-align: right;">RETURN QTY</th>
            <th style="text-align: right;">PURCHASE RATE</th>
            <th style="text-align: right;">DEBIT AMOUNT</th>
          </tr>
        </thead>
        <tbody>
          ${itemRows}
        </tbody>
      </table>

      <div class="total-box">
        <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px;">
          <span>Material Subtotal:</span>
          <span style="font-mono font-bold">${currency}${Number(rtv.subtotal || 0).toFixed(2)}</span>
        </div>
        <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 6px;">
          <span>Tax / GST Reversal:</span>
          <span style="font-mono">${currency}${Number(rtv.taxAdjustment || 0).toFixed(2)}</span>
        </div>
        <div style="border-top: 2px solid #0f172a; padding-top: 6px; display: flex; justify-content: space-between; font-size: 15px; font-weight: 900; color: #dc2626;">
          <span>NET DEBIT AMOUNT:</span>
          <span style="font-mono">${currency}${Number(rtv.totalDebitAmount || 0).toFixed(2)}</span>
        </div>
      </div>

      <div style="margin-top: 20px; font-size: 10px; color: #64748b; line-height: 1.5; border-top: 1px dashed #cbd5e1; padding-top: 8px;">
        <strong>Notice to Vendor:</strong> We have debited your ledger account for the sum of ${currency}${Number(rtv.totalDebitAmount || 0).toFixed(2)} on account of defective/rejected goods returned as detailed above. Please issue your corresponding Credit Note or acknowledge adjustment on statement of account.
      </div>

      <div class="sign-row">
        <div class="sign-col">
          DISPATCH OFFICER<br/>
          <span style="font-size: 9px; font-weight: normal; color: #64748b;">(For ${escapeHtml(settings.businessName || 'Haniffa\'s')})</span>
        </div>
        <div class="sign-col">
          TRANSPORTER / DRIVER<br/>
          <span style="font-size: 9px; font-weight: normal; color: #64748b;">(Goods Received for Transit)</span>
        </div>
        <div class="sign-col">
          SUPPLIER ACKNOWLEDGEMENT<br/>
          <span style="font-size: 9px; font-weight: normal; color: #64748b;">(Authorized Signature & Stamp)</span>
        </div>
      </div>
    </body>
    </html>
  `;
}

export function executePrintDebitNote(
  rtv: VendorReturn,
  settings: StoreSettings,
  location: Location
): boolean {
  try {
    const html = generateDebitNoteHtml(rtv, settings, location);
    return printHtmlDocument(html, `DebitNote_${rtv.debitNoteNumber}`);
  } catch (err) {
    console.error('Print debit note failed:', err);
    return false;
  }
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
 * Augments receipt HTML with a floating toolbar and auto-print script
 * for independent popup print windows.
 */
function injectPrintControlsIntoHtml(html: string, title: string): string {
  const printHideStyle = `
    <style data-injected-print-hide="true">
      @media print {
        .no-print,
        .no-print * {
          display: none !important;
          visibility: hidden !important;
          height: 0 !important;
          margin: 0 !important;
          padding: 0 !important;
          overflow: hidden !important;
        }
      }
    </style>
  `;
  const isBarcode = /barcode|label|sticker|tag/i.test(title);
  const isStatement = /ledger|statement|dossier|voucher|debit/i.test(title);
  const previewTitle = isBarcode
    ? 'Barcode Label Print Preview & Spooler'
    : isStatement
    ? 'Document Print Preview & Spooler'
    : 'Receipt Print Preview & Spooler';
  const printBtnText = isBarcode
    ? '🖨️ Print Labels (Ctrl+P)'
    : isStatement
    ? '🖨️ Print Document (Ctrl+P)'
    : '🖨️ Print Receipt (Ctrl+P)';
  const controlToolbar = `
    <div class="no-print" style="position: sticky; top: 0; background: #0f172a; color: white; padding: 10px 16px; display: flex; align-items: center; justify-content: space-between; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.15); z-index: 999999; margin-bottom: 14px; border-bottom: 2px solid #3b82f6; border-radius: 6px;">
      <div style="font-size: 13px; font-weight: 700; display: flex; align-items: center; gap: 8px;">
        <span style="font-size: 16px;">${isBarcode ? '🏷️' : isStatement ? '📄' : '🧾'}</span>
        <span>${previewTitle}</span>
      </div>
      <div style="display: flex; gap: 8px;">
        <button onclick="window.print()" style="background: #2563eb; color: white; border: none; padding: 7px 16px; border-radius: 6px; font-weight: 700; cursor: pointer; font-size: 13px; box-shadow: 0 2px 4px rgba(37,99,235,0.3);">
          ${printBtnText}
        </button>
        <button onclick="window.close()" style="background: rgba(255,255,255,0.15); color: white; border: 1px solid rgba(255,255,255,0.25); padding: 7px 12px; border-radius: 6px; font-weight: 600; cursor: pointer; font-size: 13px;">
          ✕ Close
        </button>
      </div>
    </div>
    <script>
      window.addEventListener('load', function() {
        setTimeout(function() {
          try {
            window.focus();
            window.print();
          } catch (e) {
            console.warn('Auto print error:', e);
          }
        }, 350);
      });
    </script>
  `;

  let out = html;
  if (out.includes('</head>')) {
    out = out.replace('</head>', `${printHideStyle}</head>`);
  } else {
    out = printHideStyle + out;
  }

  if (out.includes('<body>')) {
    return out.replace('<body>', '<body>' + controlToolbar);
  }
  return controlToolbar + out;
}

export interface PrintPopupResult {
  success: boolean;
  openedPopup: boolean;
  blobUrl?: string;
}

/**
 * Triggers the computer-level print dialog popup for the document.
 * Opens an authentic popup window outside iframe sandbox, fires system print dialog,
 * and falls back safely to in-page spooler / download if blocked.
 */
export function openPrintPopup(html: string, title: string = 'Receipt_Print'): PrintPopupResult {
  const augmentedHtml = injectPrintControlsIntoHtml(html, title);
  let blobUrl: string | undefined;
  try {
    const blob = new Blob([augmentedHtml], { type: 'text/html;charset=utf-8;' });
    blobUrl = URL.createObjectURL(blob);
  } catch (e) {
    console.warn('Blob creation error:', e);
  }

  // 1. Try launching an authentic browser popup window
  try {
    const width = 900;
    const height = 820;
    const left = typeof window !== 'undefined' ? Math.max(0, (window.screen.width - width) / 2) : 50;
    const top = typeof window !== 'undefined' ? Math.max(0, (window.screen.height - height) / 2) : 50;
    const features = `width=${width},height=${height},left=${left},top=${top},menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes`;

    const popup = window.open('', '_blank', features);
    if (popup && !popup.closed) {
      popup.document.open();
      popup.document.write(augmentedHtml);
      popup.document.close();
      try {
        popup.focus();
      } catch {
        // Ignore cross-context focus errors
      }
      return { success: true, openedPopup: true, blobUrl };
    }
  } catch (err) {
    console.warn('Direct popup window open failed:', err);
  }

  // 2. Try window.open with Blob URL (bypasses some popup/document.write restrictions)
  if (blobUrl) {
    try {
      const popup = window.open(blobUrl, '_blank');
      if (popup && !popup.closed) {
        return { success: true, openedPopup: true, blobUrl };
      }
    } catch (e) {
      console.warn('Blob window open failed:', e);
    }
  }

  // 3. Fallback to in-page print spooler
  const inPageOk = sendInPagePrint(html, title);

  // 4. If everything is blocked (e.g. strict sandboxed preview), provide downloadable HTML
  if (!inPageOk && html) {
    downloadHtmlDocument(augmentedHtml, `${title || 'document'}.html`);
  }

  return { success: inPageOk, openedPopup: false, blobUrl };
}

/**
 * Direct in-page print execution using #app-print-root.
 * Extracts <style> tags into <head> and body markup into #app-print-root, then invokes window.print().
 */
export function sendInPagePrint(html: string, title: string = 'Print_Document'): boolean {
  try {
    let printRoot = document.getElementById('app-print-root');
    if (!printRoot) {
      printRoot = document.createElement('div');
      printRoot.id = 'app-print-root';
      document.body.appendChild(printRoot);
    }

    const prevTitle = document.title;
    if (title) {
      document.title = title;
    }

    // Remove any stale injected print styles before adding the current job's styles
    document.querySelectorAll('style[data-print-style="true"]').forEach((el) => el.remove());

    // Extract styles & body content reliably via DOMParser when available
    const injectedStyles: HTMLStyleElement[] = [];
    let bodyContent = html;
    if (typeof DOMParser !== 'undefined') {
      const parsed = new DOMParser().parseFromString(html, 'text/html');
      parsed.querySelectorAll('style').forEach((st) => {
        const cloned = document.createElement('style');
        cloned.setAttribute('data-print-style', 'true');
        cloned.textContent = st.textContent;
        document.head.appendChild(cloned);
        injectedStyles.push(cloned);
      });
      bodyContent = parsed.body?.innerHTML || html;
    } else {
      const tempContainer = document.createElement('div');
      tempContainer.innerHTML = html;
      tempContainer.querySelectorAll('style').forEach((st) => {
        const cloned = document.createElement('style');
        cloned.setAttribute('data-print-style', 'true');
        cloned.textContent = st.textContent;
        document.head.appendChild(cloned);
        injectedStyles.push(cloned);
      });
    }

    printRoot.innerHTML = bodyContent;
    document.body.classList.add('app-printing-active');

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.title = prevTitle;
      document.body.classList.remove('app-printing-active');
      injectedStyles.forEach((st) => st.remove());
      if (printRoot) {
        printRoot.innerHTML = '';
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('afterprint', cleanup, { once: true });
    }

    // Long safety fallback (60s) so slow printer selection never blanks out the preview
    setTimeout(cleanup, 60000);

    // Synchronous execution under user click gesture triggers the native system print popup
    window.print();
    return true;
  } catch (err) {
    console.error('In-page print execution failed:', err);
    downloadHtmlDocument(html, `${title || 'document'}.html`);
    return false;
  }
}

/**
 * Universal print via off-screen iframe (kept as secondary utility).
 */
export function printViaHiddenIframe(html: string, title: string = 'Print_Document'): boolean {
  return sendInPagePrint(html, title);
}

/**
 * Downloads the HTML document directly as a standalone file.
 * Failsafe for restricted iframe preview environments.
 */
export function downloadHtmlDocument(html: string, filename: string = 'document.html') {
  try {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      try {
        if (link.parentNode) link.parentNode.removeChild(link);
      } catch {
        // Ignore
      }
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore
      }
    }, 2000);
  } catch (err) {
    console.error('Failed to download HTML document:', err);
  }
}

export interface PrintDocumentOptions {
  immediate?: boolean; // Send directly to printer
  previewModal?: boolean; // Explicitly request in-app preview modal
  documentType?: string;
  paperSize?: '80mm' | '58mm' | 'a4' | 'label';
  metadata?: Record<string, any>;
}

/**
 * Sends formatted HTML directly to computer-level printer spooler / browser print dialog popup.
 */
export function sendImmediateToPrinter(html: string, title: string = 'Print_Document'): boolean {
  const res = openPrintPopup(html, title);
  return res.openedPopup || res.success;
}

/**
 * Universal print document executor:
 * Directly triggers the computer-level print popup / browser printer dialog everywhere!
 */
export function printHtmlDocument(
  html: string,
  title: string = 'Print_Document',
  options?: PrintDocumentOptions
): boolean {
  return sendImmediateToPrinter(html, title);
}

/**
 * Triggers the computer-level print popup dialog for any document
 */
export function requestPrintPreview(payload: {
  html: string;
  title?: string;
  documentType?: string;
  paperSize?: '80mm' | '58mm' | 'a4' | 'label';
  metadata?: Record<string, any>;
}): boolean {
  return sendImmediateToPrinter(payload.html, payload.title || 'Print_Document');
}

/**
 * Universal print executor with detailed result status (popup opened, blob url, etc.)
 */
export function executePrintReceiptWithResult(
  data: ReceiptPrintData,
  settings: StoreSettings,
  location: Location
): PrintPopupResult {
  try {
    const html = generateReceiptHtml(data, settings, location);
    return openPrintPopup(html, `Receipt_${data.invoiceNumber || 'INV'}`);
  } catch (err) {
    console.error('Print receipt failed:', err);
    return { success: false, openedPopup: false };
  }
}

/**
 * Universal print executor that reliably prints the receipt across any environment.
 */
export function executePrintReceipt(
  data: ReceiptPrintData,
  settings: StoreSettings,
  location: Location
): boolean {
  try {
    const html = generateReceiptHtml(data, settings, location);
    return printHtmlDocument(html, `Receipt_${data.invoiceNumber || 'INV'}`);
  } catch (err) {
    console.error('Print receipt failed:', err);
    return false;
  }
}

/**
 * Generates plain-text slip representation suitable for clipboard or raw printer stream
 */
export function generateReceiptPlainText(
  data: ReceiptPrintData,
  settings: StoreSettings,
  location: Location
): string {
  const currency = getCurrencySymbol(settings);
  const divider = '----------------------------------------';
  const doubleDivider = '========================================';

  const bSettings = location?.branchSettings?.useCustomReceiptProfile ? location.branchSettings : undefined;
  const brandName = settings.businessName?.trim() || settings.posHeading?.trim() || 'ROYAL SILK MILLS';
  const branchName = bSettings?.branchDisplayName?.trim() || location?.name?.trim() || '';
  const showBranchSub = Boolean(branchName && branchName.toLowerCase() !== brandName.toLowerCase());
  const tagline = settings.tagline?.trim() || '';
  const storeAddr = bSettings?.branchAddress?.trim() || settings.address?.trim() || location.address || '';
  const storePhone = bSettings?.branchPhone?.trim() || settings.phone?.trim() || location.phone || '';
  const storeTax = bSettings?.branchTaxNumber?.trim() || settings.gstinTaxId?.trim() || location.taxNumber || '';

  let text = `
${brandName}
${showBranchSub ? `[ ${branchName} ]` : ''}
${tagline && tagline.toLowerCase() !== branchName.toLowerCase() ? tagline : ''}
${storeAddr}
${storeTax ? `Tax ID: ${storeTax}` : ''}${storeTax && storePhone ? ' | ' : ''}${storePhone ? `Ph: ${storePhone}` : ''}
${divider}
Bill No: ${data.invoiceNumber}
Date   : ${data.date}
Branch : ${location.name}
Pay    : ${(data.paymentMethod || 'CASH').toUpperCase()}
Customer: ${data.customerName || 'Walk-in Customer'}
${divider}
`;

  data.items.forEach((it, idx) => {
    const unitPrice = it.unitPrice ?? (it as any).price ?? it.fabric?.retailPrice ?? 0;
    const lineGross = (it.quantity || 1) * unitPrice;
    const disc =
      it.discountType === 'fixed'
        ? Math.min(lineGross, it.discountAmount || 0)
        : lineGross * ((it.discountPercent || 0) / 100);
    const net = Math.max(0, lineGross - disc);
    text += `${idx + 1}. ${it.fabric?.name || 'Item'} (${it.fabric?.code || 'FAB'})\n`;
    const isPiece = it.fabric?.unit === 'pieces';
    const unitSuf = isPiece ? ' pcs' : 'm';
    const rateSuf = isPiece ? '/pc' : '/m';
    text += `   ${it.quantity || 1}${unitSuf} @ ${currency}${unitPrice.toFixed(2)}${rateSuf} = ${currency}${net.toFixed(2)}\n`;
    if (disc > 0) {
      text += `   (Discount: -${currency}${disc.toFixed(2)})\n`;
    }
  });

  const itemDiscountsSum = data.items.reduce((sum, it) => {
    if (it.isReturn) return sum;
    const p = it.unitPrice ?? (it as any).price ?? it.fabric?.retailPrice ?? 0;
    const lineGross = (it.quantity || 1) * p;
    const itemDisc = it.discountType === 'fixed'
      ? Math.min(lineGross, it.discountAmount || 0)
      : lineGross * ((it.discountPercent || 0) / 100);
    const addlDisc = it.allocatedAdditionalDiscount || 0;
    return sum + itemDisc + addlDisc;
  }, 0);

  const totalDiscount = Math.max(
    data.discountTotal ?? 0,
    (data.itemDiscountsTotal ?? 0) + (data.additionalDiscount?.amount ?? 0),
    itemDiscountsSum
  );

  text += `${divider}
Subtotal : ${currency}${(data.subtotal ?? 0).toFixed(2)}\n`;
  if (totalDiscount > 0) {
    text += `Discount : -${currency}${totalDiscount.toFixed(2)}\n`;
  }
  if ((data.taxTotal ?? 0) > 0) {
    text += `Tax / GST: ${currency}${(data.taxTotal ?? 0).toFixed(2)}\n`;
  } else {
    text += `Tax      : 0.00 (Exempt)\n`;
  }
  text += `${doubleDivider}
GRAND TOTAL: ${currency}${(data.grandTotal ?? 0).toFixed(2)}
${doubleDivider}
`;

  if (totalDiscount > 0 && settings.receiptShowTotalSaved !== false) {
    text += `*** TOTAL SAVED: ${currency}${totalDiscount.toFixed(2)} ***\n${divider}\n`;
  }

  if (data.returnedInvoiceRef) {
    text += `LINKED PREVIOUS BILL REF: #${data.returnedInvoiceRef}\n${divider}\n`;
  }

  if (data.customNotes || (data.notes && !data.notes.includes('POS Terminal Sale') && !data.notes.includes('Draft POS Receipt'))) {
    text += `NOTES: ${data.customNotes || data.notes}\n${divider}\n`;
  }

  text += `
*** THANK YOU FOR VISITING ***
Goods once cut cannot be exchanged or refunded.
`;
  return text.trim();
}

/**
 * Triggers a test receipt print with sample fabric lines to verify printer paper & logo setup
 */
export function printTestReceipt(settings: StoreSettings, location: Location): boolean {
  const branchShort =
    (settings.invoiceNumberingScope || 'branch_unique') === 'branch_unique'
      ? extractCleanBranchCode(location)
      : (settings.invoicePrefix || 'INV').replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'INV';
  const testData: ReceiptPrintData = {
    invoiceNumber: `${branchShort}-TEST-001`,
    date: new Date().toLocaleString(),
    customerName: 'Test Customer (Printer Alignment)',
    customerPhone: '+1 (555) 019-2834',
    items: [
      {
        fabric: {
          id: 'test_1',
          code: 'SILK-MUL-01',
          barcode: '890123456789',
          name: 'Mulberry Jacquard Silk',
          category: 'Silk',
          weave: 'Jacquard',
          color: 'Crimson Gold',
          colorHex: '#990000',
          widthInches: 48,
          gsm: 140,
          rollId: 'R-TEST-1',
          batchNumber: 'B-01',
          unit: 'meters',
          costPrice: 28,
          retailPrice: 48,
          wholesalePrice: 40,
          minWholesaleQty: 10,
          taxRatePercent: 12,
          hsnCode: '5007',
          featuredImage: '',
          description: 'Sample item for printer calibration',
          stockByLocation: {},
        },
        quantity: 5,
        unitPrice: 48.0,
        discountPercent: 10,
        taxRatePercent: 12,
      },
      {
        fabric: {
          id: 'test_2',
          code: 'COT-ORG-02',
          barcode: '890123456790',
          name: 'Handspun Organic Khadi Cotton',
          category: 'Cotton',
          weave: 'Plain',
          color: 'Ivory White',
          colorHex: '#fffff0',
          widthInches: 44,
          gsm: 110,
          rollId: 'R-TEST-2',
          batchNumber: 'B-02',
          unit: 'meters',
          costPrice: 8,
          retailPrice: 16,
          wholesalePrice: 13,
          minWholesaleQty: 20,
          taxRatePercent: 5,
          hsnCode: '5208',
          featuredImage: '',
          description: 'Sample cotton for printer calibration',
          stockByLocation: {},
        },
        quantity: 8,
        unitPrice: 16.0,
        discountPercent: 0,
        taxRatePercent: 5,
      },
    ],
    subtotal: 344.0,
    discountTotal: 24.0,
    itemDiscountsTotal: 24.0,
    taxTotal: 34.4,
    grandTotal: 378.4,
    paymentMethod: 'cash',
    notes: 'TEST RECEIPT - PRINTER CALIBRATION OK',
    paperSizeOverride:
      settings.receiptPaperSize === 'thermal_58mm'
        ? '58mm'
        : settings.receiptPaperSize === 'a4_standard' || settings.receiptPaperSize === 'a5_landscape'
        ? 'a4'
        : '80mm',
  };

  return executePrintReceipt(testData, settings, location);
}

export interface ChequePrintData {
  chequeNumber: string;
  date: string;
  payeeName: string;
  amount: number;
  bankName?: string;
  invoiceReference?: string;
  memo?: string;
  draweeBranch?: string;
  type?: 'received' | 'issued';
}

function numberToWords(num: number): string {
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  
  const n = Math.floor(num);
  if (n === 0) return 'Zero';

  function convertTens(n: number): string {
    if (n < 20) return a[n];
    return b[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + a[n % 10] : '');
  }

  function convertHundreds(n: number): string {
    if (n > 99) {
      return a[Math.floor(n / 100)] + ' Hundred' + (n % 100 !== 0 ? ' ' + convertTens(n % 100) : '');
    }
    return convertTens(n);
  }

  let words = '';
  if (Math.floor(n / 1000000) > 0) {
    words += convertHundreds(Math.floor(n / 1000000)) + ' Million ';
  }
  if (Math.floor((n % 1000000) / 1000) > 0) {
    words += convertHundreds(Math.floor((n % 1000000) / 1000)) + ' Thousand ';
  }
  if (n % 1000 > 0) {
    words += convertHundreds(n % 1000);
  }

  const cents = Math.round((num - n) * 100);
  const centsText = cents > 0 ? ` and ${cents}/100` : '';
  return words.trim() + centsText + ' Only';
}

export function generateChequeSlipHtml(
  data: ChequePrintData,
  settings: StoreSettings,
  location: Location
): string {
  const currency = settings.currencySymbol || 'Rs';
  const amountWords = numberToWords(data.amount);
  const opsPaper = resolveDocumentPaperProfile(settings, 'operations', location);
  const useCustomChequePage = opsPaper.isThermal || opsPaper.isA5 || opsPaper.orientation === 'landscape';

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Bank Cheque / Payment Voucher - ${escapeHtml(data.chequeNumber)}</title>
  <style>
    @page {
      size: ${useCustomChequePage ? opsPaper.pageCssSize : '210mm 100mm'};
      margin: ${useCustomChequePage ? opsPaper.pageMarginCss : '8mm'};
    }
    body {
      font-family: 'Courier New', Courier, monospace, system-ui, sans-serif;
      margin: 0;
      padding: 12px;
      color: #111;
      background: #fff;
    }
    .cheque-container {
      width: 194mm;
      border: 2px solid #333;
      padding: 16px 20px;
      box-sizing: border-box;
      position: relative;
      background: #fafaf8;
    }
    .watermark {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%) rotate(-15deg);
      font-size: 40px;
      color: rgba(0, 0, 0, 0.04);
      font-weight: bold;
      text-transform: uppercase;
      pointer-events: none;
      white-space: nowrap;
    }
    .bank-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #222;
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .bank-name {
      font-size: 16px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 1px;
    }
    .bank-branch {
      font-size: 11px;
      color: #555;
    }
    .date-box {
      border: 1px solid #333;
      padding: 4px 10px;
      font-weight: bold;
      font-size: 13px;
      background: #fff;
      letter-spacing: 2px;
    }
    .row {
      display: flex;
      align-items: baseline;
      margin-bottom: 10px;
      font-size: 13px;
    }
    .row-label {
      font-weight: bold;
      white-space: nowrap;
      margin-right: 8px;
    }
    .underline-fill {
      flex: 1;
      border-bottom: 1px dashed #444;
      padding-bottom: 2px;
      font-weight: 600;
    }
    .amount-box {
      border: 2px solid #222;
      background: #fff;
      padding: 6px 14px;
      font-size: 16px;
      font-weight: 900;
      letter-spacing: 1px;
      white-space: nowrap;
    }
    .footer-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      margin-top: 24px;
      padding-top: 10px;
    }
    .sign-box {
      text-align: center;
      width: 180px;
      border-top: 1px solid #333;
      padding-top: 4px;
      font-size: 11px;
      font-weight: bold;
    }
    .micr-band {
      margin-top: 14px;
      padding-top: 6px;
      border-top: 1px dashed #aaa;
      font-family: monospace;
      font-size: 14px;
      letter-spacing: 3px;
      text-align: center;
      color: #333;
    }
  </style>
</head>
<body>
  <div class="cheque-container">
    <div class="watermark">OFFICIAL CHEQUE SLIP</div>
    <div class="bank-header">
      <div>
        <div class="bank-name">${escapeHtml(data.bankName || 'MERCHANT CLEARING BANK')}</div>
        <div class="bank-branch">Branch: ${escapeHtml(location.name)} • ${escapeHtml(location.address || settings.address || '')}</div>
      </div>
      <div>
        <div style="font-size: 9px; text-transform: uppercase; margin-bottom: 2px; text-align: right; color: #555;">DATE (DD-MM-YYYY)</div>
        <div class="date-box">${escapeHtml(data.date)}</div>
      </div>
    </div>

    <div class="row">
      <span class="row-label">PAY TO:</span>
      <span class="underline-fill">${escapeHtml(data.payeeName)}</span>
      <span style="margin: 0 8px; font-weight: bold;">OR BEARER</span>
    </div>

    <div class="row">
      <span class="row-label">THE SUM OF:</span>
      <span class="underline-fill" style="font-size: 12px;">${escapeHtml(amountWords)}</span>
      <div class="amount-box">${currency} ${data.amount.toFixed(2)}</div>
    </div>

    <div class="row" style="margin-top: 6px;">
      <span class="row-label">MEMO / REF:</span>
      <span class="underline-fill" style="font-size: 11px; color: #444;">
        Invoice/Bill: ${escapeHtml(data.invoiceReference || 'N/A')} • ${escapeHtml(data.memo || 'Textile Merchandise Settlement')}
      </span>
    </div>

    <div class="footer-row">
      <div>
        <div style="font-size: 10px; color: #666;">Cheque / Instrument No:</div>
        <div style="font-family: monospace; font-size: 14px; font-weight: bold;">${escapeHtml(data.chequeNumber)}</div>
        <div style="font-size: 10px; color: #555; ${getOrgNameFontInlineCssString(settings)}">Store: ${escapeHtml(settings.businessName || 'Takkufy Textiles')}</div>
      </div>
      <div class="sign-box">
        AUTHORIZED SIGNATORY<br/>
        <span style="font-size: 9px; font-weight: normal; color: #555;">(Please sign above)</span>
      </div>
    </div>

    <div class="micr-band">
      ⑆ ${escapeHtml(data.chequeNumber.replace(/[^0-9]/g, '').padStart(6, '0'))} ⑆ 110002014⑆ 001248⑈ 10
    </div>
  </div>
</body>
</html>
  `;
}

export function executePrintChequeSlip(
  data: ChequePrintData,
  settings: StoreSettings,
  location: Location
): boolean {
  try {
    const html = generateChequeSlipHtml(data, settings, location);
    return printHtmlDocument(html, `Cheque_${data.chequeNumber || 'CHQ'}`);
  } catch (err) {
    console.error('Print cheque failed:', err);
    return false;
  }
}

export interface ProductAuditDossierPrintData {
  fabric: {
    name: string;
    code: string;
    barcode?: string;
    category?: string;
    color?: string;
    unit?: string;
    batchNumber?: string;
    mfdDate?: string;
    expiryDate?: string;
    hsnCode?: string;
    taxRatePercent?: number;
    costPrice?: number;
    wholesalePrice?: number;
    retailPrice: number;
    supplierName?: string;
    stockByLocation?: Record<string, number>;
  };
  supplier?: {
    name: string;
    companyName?: string;
    phone?: string;
    city?: string;
  };
  purchaseDate: string;
  purchaseBillNo: string;
  currentStock: number;
  totalSoldQty: number;
  totalSalesRevenue: number;
  totalReturnedQty: number;
  totalCustomerReturnedQty: number;
  totalVendorReturnedQty: number;
  totalCameQty: number;
  locations: Location[];
  sales: Array<{
    date: string;
    invoiceNumber: string;
    customerName: string;
    quantity: number;
    unitPrice: number;
    total: number;
    cashier: string;
  }>;
  inwardPOs: Array<{
    poNumber: string;
    date: string;
    supplierName: string;
    orderedQty: number;
    receivedQty: number;
    costRate: number;
    sourceType?: 'Purchase Bill' | 'GRN' | 'Inward PO' | 'Purchase Order';
  }>;
  customerReturns: Array<{
    date: string;
    returnNumber: string;
    originalInvoiceNumber: string;
    customerName: string;
    processedBy?: string;
    branchName?: string;
    returnType?: string;
    returnVoucherNumber?: string;
    quantity: number;
    refundAmount: number;
  }>;
  vendorReturns: Array<{
    date: string;
    debitNoteNumber: string;
    returnNumber?: string;
    supplierName: string;
    quantity: number;
    reason: string;
    totalDebit: number;
  }>;
  canSeeCostPrice: boolean;
}

/**
 * Generates an executive A4 printable audit dossier document for product lifecycle tracking.
 */
export function generateProductAuditDossierHtml(
  data: ProductAuditDossierPrintData,
  settings: StoreSettings
): string {
  const currency = getCurrencySymbol(settings);
  const unitLabel = data.fabric.unit === 'pieces' ? 'pcs' : 'meters';
  const reportsPaper = resolveDocumentPaperProfile(settings, 'reports');

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Audit_Dossier_${escapeHtml(data.fabric.code)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    ${buildAdaptiveDocumentCss(reportsPaper)}
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      padding: 24px;
      font-size: 11px;
      line-height: 1.4;
    }
    .dossier-container {
      max-width: 820px;
      margin: 0 auto;
    }
    .header-box {
      border-bottom: 2px solid #0f172a;
      padding-bottom: 12px;
      margin-bottom: 16px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
    }
    .biz-title {
      font-size: 18px;
      color: #0f172a;
      ${getOrgNameFontInlineCssString(settings)}
    }
    .biz-sub {
      font-size: 10px;
      color: #475569;
      margin-top: 2px;
    }
    .badge-dossier {
      background: #0f172a;
      color: #ffffff;
      padding: 4px 10px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      display: inline-block;
    }
    .meta-time {
      font-size: 9px;
      color: #64748b;
      margin-top: 4px;
      text-align: right;
    }
    .prod-summary {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 12px;
      margin-bottom: 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .prod-name {
      font-size: 15px;
      font-weight: 700;
      color: #0f172a;
    }
    .prod-details {
      font-size: 10px;
      color: #475569;
      margin-top: 2px;
    }
    .rate-box {
      text-align: right;
    }
    .rate-val {
      font-size: 15px;
      font-weight: 800;
      color: #0f172a;
      font-family: monospace;
    }
    .grid-pillars {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-bottom: 16px;
    }
    .pillar-card {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      background: #ffffff;
    }
    .pillar-label {
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      color: #64748b;
    }
    .pillar-qty {
      font-size: 14px;
      font-weight: 800;
      font-family: monospace;
      margin-top: 3px;
    }
    .pillar-sub {
      font-size: 8.5px;
      color: #64748b;
      margin-top: 2px;
    }
    .sec-title {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #1e293b;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 4px;
      margin-top: 14px;
      margin-bottom: 6px;
      display: flex;
      justify-content: space-between;
    }
    table.data-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.5px;
      margin-bottom: 12px;
    }
    table.data-table th {
      background: #f1f5f9;
      color: #475569;
      font-weight: 700;
      text-align: left;
      padding: 5px 8px;
      border: 1px solid #e2e8f0;
    }
    table.data-table td {
      padding: 4px 8px;
      border: 1px solid #e2e8f0;
      color: #1e293b;
    }
    table.data-table tr:nth-child(even) td {
      background: #f8fafc;
    }
    .text-right { text-align: right; }
    .mono { font-family: monospace; font-size: 10px; }
    .sign-block {
      margin-top: 24px;
      padding-top: 16px;
      border-top: 1px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      page-break-inside: avoid;
    }
    .sign-line {
      width: 180px;
      border-top: 1px dashed #64748b;
      padding-top: 4px;
      font-size: 9px;
      color: #475569;
      text-align: center;
    }
    @media print {
      body { padding: 0; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="dossier-container">
    <div class="header-box">
      <div>
        <div class="biz-title">${escapeHtml(settings.businessName || 'Textile Emporium')}</div>
        <div class="biz-sub">${escapeHtml(settings.address || 'Flagship Store')} • Phone: ${escapeHtml(settings.phone || 'N/A')}</div>
        <div class="biz-sub">GSTIN/Tax ID: ${escapeHtml(settings.gstinTaxId || 'N/A')}</div>
      </div>
      <div style="text-align: right;">
        <span class="badge-dossier">Product Lifecycle Dossier</span>
        <div class="meta-time">Printed: ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString()}</div>
      </div>
    </div>

    <div class="prod-summary">
      <div>
        <div class="prod-name">${escapeHtml(data.fabric.name)}</div>
        <div class="prod-details">
          Code: <strong>${escapeHtml(data.fabric.code)}</strong> | 
          Barcode: <strong>${escapeHtml(data.fabric.barcode || data.fabric.code)}</strong> | 
          Category: <strong>${escapeHtml(data.fabric.category || 'General')}</strong> | 
          Color: <strong>${escapeHtml(data.fabric.color || 'Standard')}</strong> | 
          HSN: <strong>${escapeHtml(data.fabric.hsnCode || 'N/A')}</strong>
          ${data.fabric.mfdDate ? ` | MFD: <strong>${escapeHtml(data.fabric.mfdDate)}</strong>` : ''}
          ${data.fabric.expiryDate ? ` | EXP: <strong>${escapeHtml(data.fabric.expiryDate)}</strong>` : ''}
        </div>
      </div>
      <div class="rate-box">
        <div style="font-size: 9px; color: #64748b;">Retail Selling Rate</div>
        <div class="rate-val">${currency}${Number(data.fabric?.retailPrice || 0).toFixed(2)} / ${unitLabel}</div>
      </div>
    </div>

    <div class="grid-pillars">
      <div class="pillar-card" style="border-left: 3px solid #6366f1;">
        <div class="pillar-label">1. Sourced / Came</div>
        <div class="pillar-qty" style="color: #4338ca;">${data.totalCameQty.toFixed(1)} ${unitLabel}</div>
        <div class="pillar-sub">Ref: ${escapeHtml(data.purchaseBillNo)}</div>
      </div>
      <div class="pillar-card" style="border-left: 3px solid #0284c7;">
        <div class="pillar-label">2. Total Sold (POS)</div>
        <div class="pillar-qty" style="color: #0369a1;">${data.totalSoldQty.toFixed(1)} ${unitLabel}</div>
        <div class="pillar-sub">${currency}${data.totalSalesRevenue.toFixed(2)} rev</div>
      </div>
      <div class="pillar-card" style="border-left: 3px solid #d97706;">
        <div class="pillar-label">3. Total Returned</div>
        <div class="pillar-qty" style="color: #b45309;">${data.totalReturnedQty.toFixed(1)} ${unitLabel}</div>
        <div class="pillar-sub">Cust: ${data.totalCustomerReturnedQty.toFixed(1)} | RTV: ${data.totalVendorReturnedQty.toFixed(1)}</div>
      </div>
      <div class="pillar-card" style="border-left: 3px solid #059669;">
        <div class="pillar-label">4. Current Stock</div>
        <div class="pillar-qty" style="color: #047857;">${data.currentStock.toFixed(1)} ${unitLabel}</div>
        <div class="pillar-sub">Across active branches</div>
      </div>
    </div>

    <div class="sec-title">
      <span>Branch Inventory Availability Breakdown</span>
      <span>Total: ${data.currentStock.toFixed(1)} ${unitLabel}</span>
    </div>
    <table class="data-table">
      <thead>
        <tr>
          <th>Branch / Location</th>
          <th>Type / City</th>
          <th class="text-right">Stock Level</th>
          <th class="text-right">Valuation (Cost)</th>
          <th class="text-right">Valuation (Retail)</th>
        </tr>
      </thead>
      <tbody>
        ${data.locations.map((loc) => {
          const qty = Number(data.fabric.stockByLocation?.[loc.id] || 0);
          return `
            <tr>
              <td><strong>${escapeHtml(loc.name)}</strong></td>
              <td>${escapeHtml((loc as any).city || loc.address || 'Branch')} (${loc.type || 'store'})</td>
              <td class="text-right mono">${qty.toFixed(1)} ${unitLabel}</td>
              <td class="text-right mono">${data.canSeeCostPrice ? `${currency}${(qty * Number(data.fabric.costPrice || 0)).toFixed(2)}` : '••••••'}</td>
              <td class="text-right mono">${currency}${(qty * data.fabric.retailPrice).toFixed(2)}</td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>

    <div class="sec-title">
      <span>Sourcing, Purchase Bills, GRNs &amp; POs (${data.inwardPOs.length})</span>
      <span>Bill Ref: ${escapeHtml(data.purchaseBillNo)}</span>
    </div>
    ${data.inwardPOs.length === 0 ? `
      <div style="font-size: 10px; color: #64748b; font-style: italic; margin-bottom: 8px;">Direct inward batch sourced on ${escapeHtml(data.purchaseDate)} via Bill #${escapeHtml(data.purchaseBillNo)}.</div>
    ` : `
      <table class="data-table">
        <thead>
          <tr>
            <th>Doc / Bill #</th>
            <th>Source</th>
            <th>Date</th>
            <th>Supplier</th>
            <th class="text-right">Ordered</th>
            <th class="text-right">Received</th>
            <th class="text-right">Unit Rate</th>
          </tr>
        </thead>
        <tbody>
          ${data.inwardPOs.map((po) => `
            <tr>
              <td class="mono"><strong>${escapeHtml(po.poNumber)}</strong></td>
              <td>${escapeHtml(po.sourceType || 'Inward PO')}</td>
              <td class="mono">${escapeHtml(po.date)}</td>
              <td>${escapeHtml(po.supplierName)}</td>
              <td class="text-right mono">${po.orderedQty.toFixed(1)} ${unitLabel}</td>
              <td class="text-right mono">${po.receivedQty.toFixed(1)} ${unitLabel}</td>
              <td class="text-right mono">${data.canSeeCostPrice ? `${currency}${po.costRate.toFixed(2)}` : '••••'}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `}

    <div class="sec-title">
      <span>POS Sales Transactions (${data.sales.length})</span>
      <span>Total Sold: ${data.totalSoldQty.toFixed(1)} ${unitLabel}</span>
    </div>
    ${data.sales.length === 0 ? `
      <div style="font-size: 10px; color: #64748b; font-style: italic; margin-bottom: 8px;">No sales transactions recorded yet.</div>
    ` : `
      <table class="data-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Invoice #</th>
            <th>Customer</th>
            <th class="text-right">Qty</th>
            <th class="text-right">Rate</th>
            <th class="text-right">Total</th>
            <th>Cashier</th>
          </tr>
        </thead>
        <tbody>
          ${data.sales.slice(0, 15).map((s) => `
            <tr>
              <td class="mono">${new Date(s.date).toLocaleDateString()}</td>
              <td class="mono"><strong>${escapeHtml(s.invoiceNumber)}</strong></td>
              <td>${escapeHtml(s.customerName)}</td>
              <td class="text-right mono">${s.quantity.toFixed(1)} ${unitLabel}</td>
              <td class="text-right mono">${currency}${s.unitPrice.toFixed(2)}</td>
              <td class="text-right mono"><strong>${currency}${s.total.toFixed(2)}</strong></td>
              <td>${escapeHtml(s.cashier)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      ${data.sales.length > 15 ? `<div style="font-size: 9px; color: #64748b; text-align: right;">+ Showing first 15 of ${data.sales.length} records</div>` : ''}
    `}

    <div class="sec-title">
      <span>Customer POS Returns &amp; Returnee Attribution (${data.customerReturns.length})</span>
      <span>Total Returned: ${data.totalCustomerReturnedQty.toFixed(1)} ${unitLabel}</span>
    </div>
    ${data.customerReturns.length === 0 ? `
      <div style="font-size: 10px; color: #64748b; font-style: italic; margin-bottom: 8px;">No customer returns logged for this product.</div>
    ` : `
      <table class="data-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Return / Voucher #</th>
            <th>Orig Inv #</th>
            <th>Customer</th>
            <th>Processed By (Staff)</th>
            <th>Branch</th>
            <th>Type</th>
            <th class="text-right">Qty</th>
            <th class="text-right">Refund Value</th>
          </tr>
        </thead>
        <tbody>
          ${data.customerReturns.slice(0, 20).map((r) => `
            <tr>
              <td class="mono">${escapeHtml(String(r.date || '').slice(0, 10))}</td>
              <td class="mono"><strong>${escapeHtml(r.returnVoucherNumber || r.returnNumber)}</strong></td>
              <td class="mono">${escapeHtml(r.originalInvoiceNumber)}</td>
              <td>${escapeHtml(r.customerName)}</td>
              <td><strong>${escapeHtml(r.processedBy || 'Staff')}</strong></td>
              <td>${escapeHtml(r.branchName || 'Branch')}</td>
              <td>${escapeHtml(r.returnType || 'Refund')}</td>
              <td class="text-right mono">${Number(r.quantity || 0).toFixed(1)} ${unitLabel}</td>
              <td class="text-right mono">${currency}${Number(r.refundAmount || 0).toFixed(2)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `}

    <div class="sign-block">
      <div class="sign-line">
        Inventory Auditor Signature
      </div>
      <div class="sign-line">
        Store Manager Certification
      </div>
      <div class="sign-line">
        Physical Verification Stamp
      </div>
    </div>
  </div>
</body>
</html>
  `;
}

export function executePrintAuditDossier(
  data: ProductAuditDossierPrintData,
  settings: StoreSettings
): boolean {
  try {
    const html = generateProductAuditDossierHtml(data, settings);
    return printHtmlDocument(html, `Audit_Dossier_${data.fabric.code}`);
  } catch (err) {
    console.error('Print audit dossier failed:', err);
    return false;
  }
}

/**
 * Generates an executive summary-only Statement of Account / Ledger for a Vendor (or Customer-category account)
 * filtered by [fromDate, toDate]. Starts cleanly with Opening Balance B/F on `fromDate` and reconciles
 * through to Closing Balance & Current Balance — omitting detailed product breakdowns.
 */
export function generateVendorLedgerHtml(
  statement: VendorLedgerStatement,
  settings: StoreSettings,
  location: Location
): string {
  const currency = getCurrencySymbol(settings);
  const { supplier, fromDate, toDate, openingBalance, closingBalance, currentBalance, periodPurchases, periodPayments, periodReturns, rows } = statement;
  const businessName = settings.businessName?.trim() || location?.name || 'Textile Store';
  const address = settings.address?.trim() || location?.address || '';
  const phone = settings.phone?.trim() || location?.phone || '';
  const printedOn = new Date().toLocaleString();
  const ledgerPaper = resolveDocumentPaperProfile(settings, 'ledgers', location);

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Vendor Ledger Statement - ${escapeHtml(supplier.name)} (${escapeHtml(fromDate)} to ${escapeHtml(toDate)})</title>
  <style>
    @page { size: ${ledgerPaper.pageCssSize}; margin: ${ledgerPaper.pageMarginCss}; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      font-size: 11px;
      line-height: 1.45;
      background: #ffffff;
    }
    .sheet { max-width: 780px; margin: 0 auto; }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 12px;
      margin-bottom: 14px;
    }
    .biz-title { font-size: 18px; font-weight: 900; letter-spacing: 0.4px; text-transform: uppercase; }
    .biz-meta { font-size: 10px; color: #475569; margin-top: 2px; }
    .doc-badge { text-align: right; }
    .doc-badge h1 { margin: 0; font-size: 15px; font-weight: 900; letter-spacing: 0.5px; color: #1e1b4b; text-transform: uppercase; }
    .doc-badge .period { font-size: 10.5px; font-family: monospace; font-weight: 700; color: #334155; margin-top: 3px; }
    .party-grid {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 10px 12px;
      margin-bottom: 12px;
    }
    .party-box h4 { margin: 0 0 3px 0; font-size: 9px; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b; }
    .party-box .name { font-size: 13px; font-weight: 800; color: #0f172a; }
    .kpi-strip {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 8px;
      margin-bottom: 14px;
    }
    .kpi {
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 7px 9px;
      background: #ffffff;
    }
    .kpi.highlight { background: #eef2ff; border-color: #c7d2fe; }
    .kpi .lbl { font-size: 8.5px; font-weight: 700; text-transform: uppercase; color: #64748b; display: block; }
    .kpi .val { font-size: 12px; font-weight: 900; font-family: monospace; color: #0f172a; margin-top: 2px; display: block; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
    th {
      background: #f1f5f9;
      color: #334155;
      font-size: 9.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.3px;
      padding: 7px 8px;
      border-top: 1px solid #94a3b8;
      border-bottom: 1px solid #94a3b8;
      text-align: left;
    }
    td {
      padding: 6px 8px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
      font-size: 10.5px;
    }
    .mono { font-family: monospace; }
    .text-right { text-align: right; }
    .opening-row td {
      background: #f8fafc;
      font-weight: 700;
      border-bottom: 1.5px solid #cbd5e1;
    }
    .closing-row td {
      background: #f1f5f9;
      font-weight: 900;
      border-top: 1.5px solid #64748b;
      border-bottom: 2px solid #0f172a;
    }
    .footer-note {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      margin-top: 20px;
      padding-top: 10px;
      border-top: 1px dashed #cbd5e1;
      font-size: 9.5px;
      color: #64748b;
    }
    .sig { border-top: 1px solid #475569; padding-top: 4px; width: 170px; text-align: center; font-weight: 700; color: #334155; }
    @media print {
      .no-print,
      .no-print * {
        display: none !important;
        visibility: hidden !important;
      }
    }
    ${buildAdaptiveDocumentCss(ledgerPaper)}
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="biz-title">${escapeHtml(businessName)}</div>
        <div class="biz-meta">${escapeHtml(address)}${phone ? ` • Ph: ${escapeHtml(phone)}` : ''}</div>
        ${settings.gstinTaxId ? `<div class="biz-meta">Tax ID / GSTIN: ${escapeHtml(settings.gstinTaxId)}</div>` : ''}
      </div>
      <div class="doc-badge">
        <h1>Statement of Account (Summary)</h1>
        <div class="period">Period: ${escapeHtml(fromDate)} to ${escapeHtml(toDate)}</div>
        <div class="biz-meta">Printed: ${escapeHtml(printedOn)}</div>
      </div>
    </div>

    <div class="party-grid">
      <div class="party-box">
        <h4>Account / Party Details</h4>
        <div class="name">${escapeHtml(supplier.name)}</div>
        <div class="biz-meta">Category: <strong>${escapeHtml(supplier.category || 'Vendor')}</strong>${supplier.companyName ? ` • ${escapeHtml(supplier.companyName)}` : ''}</div>
        <div class="biz-meta">${supplier.phone ? `Ph: ${escapeHtml(supplier.phone)}` : 'Ph: N/A'}${supplier.city ? ` • ${escapeHtml(supplier.city)}` : ''}</div>
      </div>
      <div class="party-box" style="text-align: right;">
        <h4>Statement Branch & Currency</h4>
        <div class="name" style="font-size: 11.5px;">${escapeHtml(location?.name || 'Head Office')}</div>
        <div class="biz-meta">Currency: <strong>${escapeHtml(currency)}</strong></div>
        <div class="biz-meta">Summary Format (Voucher Totals Only)</div>
      </div>
    </div>

    <div class="kpi-strip">
      <div class="kpi">
        <span class="lbl">Opening (${escapeHtml(fromDate)})</span>
        <span class="val">${currency} ${openingBalance.toFixed(2)}</span>
      </div>
      <div class="kpi">
        <span class="lbl">Period Purchases (+)</span>
        <span class="val">${currency} ${periodPurchases.toFixed(2)}</span>
      </div>
      <div class="kpi">
        <span class="lbl">Paid / Returns (-)</span>
        <span class="val" style="color: #047857;">${currency} ${(periodPayments + periodReturns).toFixed(2)}</span>
      </div>
      <div class="kpi">
        <span class="lbl">Closing (${escapeHtml(toDate)})</span>
        <span class="val">${currency} ${closingBalance.toFixed(2)}</span>
      </div>
      <div class="kpi highlight">
        <span class="lbl">Current Balance</span>
        <span class="val" style="color: ${currentBalance > 0 ? '#b91c1c' : '#047857'};">${currency} ${currentBalance.toFixed(2)}</span>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th style="width: 82px;">Date</th>
          <th style="width: 110px;">Voucher / Ref</th>
          <th style="width: 105px;">Type</th>
          <th>Mode / Particulars</th>
          <th class="text-right" style="width: 92px;">Purchases (+)</th>
          <th class="text-right" style="width: 92px;">Paid / Cr (-)</th>
          <th class="text-right" style="width: 100px;">Balance</th>
        </tr>
      </thead>
      <tbody>
        <tr class="opening-row">
          <td class="mono">${escapeHtml(fromDate)}</td>
          <td class="mono">OPENING B/F</td>
          <td>Balance B/F</td>
          <td>Opening Balance as on ${escapeHtml(fromDate)}</td>
          <td class="text-right mono">-</td>
          <td class="text-right mono">-</td>
          <td class="text-right mono">${currency} ${openingBalance.toFixed(2)}</td>
        </tr>
        ${
          rows.length === 0
            ? `<tr><td colspan="7" style="text-align: center; padding: 18px; color: #64748b; font-style: italic;">No ledger vouchers recorded within ${escapeHtml(fromDate)} to ${escapeHtml(toDate)}.</td></tr>`
            : rows
                .map(
                  (r) => `
          <tr>
            <td class="mono">${escapeHtml(r.date)}</td>
            <td class="mono"><strong>${escapeHtml(r.referenceNumber)}</strong></td>
            <td>${escapeHtml(r.typeLabel)}</td>
            <td>${escapeHtml(r.paymentMethodLabel)}${r.particulars ? ` — ${escapeHtml(r.particulars)}` : ''}</td>
            <td class="text-right mono">${r.purchaseAmount > 0 ? `${currency} ${r.purchaseAmount.toFixed(2)}` : '-'}</td>
            <td class="text-right mono" style="color: ${r.creditOrPaidAmount > 0 ? '#047857' : 'inherit'};">${r.creditOrPaidAmount > 0 ? `${currency} ${r.creditOrPaidAmount.toFixed(2)}` : '-'}</td>
            <td class="text-right mono"><strong>${currency} ${r.runningBalance.toFixed(2)}</strong></td>
          </tr>`
                )
                .join('')
        }
        <tr class="closing-row">
          <td class="mono">${escapeHtml(toDate)}</td>
          <td class="mono">CLOSING C/F</td>
          <td>Period Total</td>
          <td>Closing Balance as on ${escapeHtml(toDate)} (Current Bal: ${currency} ${currentBalance.toFixed(2)})</td>
          <td class="text-right mono">${currency} ${periodPurchases.toFixed(2)}</td>
          <td class="text-right mono">${currency} ${(periodPayments + periodReturns).toFixed(2)}</td>
          <td class="text-right mono">${currency} ${closingBalance.toFixed(2)}</td>
        </tr>
      </tbody>
    </table>

    <div class="footer-note">
      <div>
        <div>Summary ledger statement excludes item-level fabric breakdowns.</div>
        <div>Discrepancies, if any, should be reported within 7 days of statement receipt.</div>
      </div>
      <div class="sig">Authorised Signatory</div>
    </div>
  </div>
</body>
</html>
  `;
}

export function executePrintVendorLedger(
  statement: VendorLedgerStatement,
  settings: StoreSettings,
  location: Location
): boolean {
  try {
    const html = generateVendorLedgerHtml(statement, settings, location);
    return printHtmlDocument(
      html,
      `Vendor_Ledger_${statement.supplier.name}_${statement.fromDate}_to_${statement.toDate}`
    );
  } catch (err) {
    console.error('Print vendor ledger failed:', err);
    return false;
  }
}


