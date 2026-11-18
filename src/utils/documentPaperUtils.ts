import {
  DocumentPaperSectionKey,
  DocumentSectionPaperConfig,
  Location,
  ReceiptPaperSizeOption,
  StoreSettings,
} from '../types';

export interface DocumentPaperSectionMeta {
  key: DocumentPaperSectionKey;
  title: string;
  shortCode: string;
  description: string;
  recommendedPaper: ReceiptPaperSizeOption | 'inherit';
  defaultOrientation: 'auto' | 'portrait' | 'landscape';
}

export const DOCUMENT_PAPER_SECTIONS: DocumentPaperSectionMeta[] = [
  {
    key: 'posReceipt',
    title: 'POS Sales Receipts & Z-Reports',
    shortCode: 'POS',
    description: 'Customer tax invoices, checkout cash slips, exchange slips, and End-of-Day Z-Reports.',
    recommendedPaper: 'inherit',
    defaultOrientation: 'auto',
  },
  {
    key: 'returnVoucher',
    title: 'Return Credit Vouchers (RV)',
    shortCode: 'RV',
    description: 'Scannable deferred return barcode slips issued instead of immediate refund.',
    recommendedPaper: 'inherit',
    defaultOrientation: 'portrait',
  },
  {
    key: 'ledgers',
    title: 'Ledgers & Account Statements',
    shortCode: 'LDG',
    description: 'Vendor/Supplier ledger statements, customer credit aging ledgers, and party balances.',
    recommendedPaper: 'a4_standard',
    defaultOrientation: 'portrait',
  },
  {
    key: 'reports',
    title: 'Reports, Stock & Analytics',
    shortCode: 'RPT',
    description: 'Sales & Tax statements, inventory valuation, dead stock audits, peak times, and dossiers.',
    recommendedPaper: 'a4_standard',
    defaultOrientation: 'landscape',
  },
  {
    key: 'operations',
    title: 'Debit Notes, GRNs, Transfers & Cheques',
    shortCode: 'OPS',
    description: 'Vendor debit notes, inter-branch gate passes, GRNs, tailoring job cards, and cheque slips.',
    recommendedPaper: 'a4_standard',
    defaultOrientation: 'portrait',
  },
];

export interface ResolvedDocumentPaperProfile {
  section: DocumentPaperSectionKey;
  paperSize: ReceiptPaperSizeOption;
  is58mm: boolean;
  is80mm: boolean;
  isThermal: boolean;
  isA4: boolean;
  isA5: boolean;
  orientation: 'portrait' | 'landscape';
  pageCssSize: string;
  pageMarginCss: string;
  containerWidthCss: string;
  baseFontSizePx: number;
  compactMode: boolean;
  showStoreHeader: boolean;
  label: string;
}

const PAPER_LABELS: Record<ReceiptPaperSizeOption, string> = {
  thermal_80mm: 'Thermal 80mm Roll',
  thermal_58mm: 'Thermal 58mm Roll',
  a4_standard: 'A4 Sheet',
  a5_landscape: 'A5 Half-Sheet',
};

export function resolveDocumentPaperProfile(
  settings: StoreSettings | null | undefined,
  section: DocumentPaperSectionKey,
  location?: Location | null,
  overrides?: {
    paperSizeOverride?: '80mm' | '58mm' | 'a4' | ReceiptPaperSizeOption;
    defaultLandscape?: boolean;
  }
): ResolvedDocumentPaperProfile {
  const safeSettings = settings || ({ receiptPaperSize: 'thermal_80mm' } as StoreSettings);
  const bSettings = location?.branchSettings?.useCustomReceiptProfile ? location.branchSettings : undefined;

  const sectionMeta = DOCUMENT_PAPER_SECTIONS.find((s) => s.key === section);
  const globalDefaultPaper: ReceiptPaperSizeOption = (() => {
    if (bSettings?.branchPaperSize) return bSettings.branchPaperSize;
    if (safeSettings.receiptPaperSize) return safeSettings.receiptPaperSize;
    if (safeSettings.selectedReceiptPrinterId === 'xprinter_pos58') return 'thermal_58mm';
    if (safeSettings.selectedReceiptPrinterId === 'standard_laser_a4') return 'a4_standard';
    return 'thermal_80mm';
  })();

  const branchSecCfg: DocumentSectionPaperConfig | undefined =
    bSettings?.branchDocumentPaperSettings?.[section];
  const globalSecCfg: DocumentSectionPaperConfig | undefined =
    safeSettings.documentPaperSettings?.[section];

  const mergedSecCfg: DocumentSectionPaperConfig = {
    paperSize: sectionMeta?.recommendedPaper ?? 'inherit',
    orientation: sectionMeta?.defaultOrientation ?? 'auto',
    showStoreHeader: true,
    compactMode: false,
    ...(globalSecCfg || {}),
    ...(branchSecCfg && branchSecCfg.paperSize !== 'inherit' ? branchSecCfg : {}),
  };

  let effectivePaper: ReceiptPaperSizeOption;
  if (overrides?.paperSizeOverride) {
    if (overrides.paperSizeOverride === '58mm') effectivePaper = 'thermal_58mm';
    else if (overrides.paperSizeOverride === '80mm') effectivePaper = 'thermal_80mm';
    else if (overrides.paperSizeOverride === 'a4') effectivePaper = 'a4_standard';
    else effectivePaper = overrides.paperSizeOverride;
  } else if (mergedSecCfg.paperSize && mergedSecCfg.paperSize !== 'inherit') {
    effectivePaper = mergedSecCfg.paperSize;
  } else {
    effectivePaper = globalDefaultPaper;
  }

  const is58mm = effectivePaper === 'thermal_58mm';
  const is80mm = effectivePaper === 'thermal_80mm';
  const isThermal = is58mm || is80mm;
  const isA5 = effectivePaper === 'a5_landscape';
  const isA4 = effectivePaper === 'a4_standard';

  let orientation: 'portrait' | 'landscape' = 'portrait';
  if (mergedSecCfg.orientation === 'landscape') {
    orientation = 'landscape';
  } else if (mergedSecCfg.orientation === 'portrait') {
    orientation = 'portrait';
  } else if (isA5) {
    orientation = 'landscape';
  } else if (overrides?.defaultLandscape && !isThermal) {
    orientation = 'landscape';
  }

  const pageCssSize = is58mm
    ? '58mm auto'
    : is80mm
    ? '80mm auto'
    : isA5
    ? `A5 ${orientation}`
    : `A4 ${orientation}`;

  const pageMarginCss = is58mm ? '2mm' : is80mm ? '3mm' : isA5 ? '8mm' : '11mm';
  const containerWidthCss = is58mm
    ? '52mm'
    : is80mm
    ? '74mm'
    : isA5
    ? orientation === 'landscape'
      ? '192mm'
      : '132mm'
    : orientation === 'landscape'
    ? '272mm'
    : '190mm';

  const compactMode = Boolean(mergedSecCfg.compactMode);
  const baseFontSizePx = is58mm
    ? compactMode
      ? 9
      : 10
    : is80mm
    ? compactMode
      ? 10
      : 11
    : isA5
    ? compactMode
      ? 10
      : 10.5
    : compactMode
    ? 10.5
    : 11.5;

  return {
    section,
    paperSize: effectivePaper,
    is58mm,
    is80mm,
    isThermal,
    isA4,
    isA5,
    orientation,
    pageCssSize,
    pageMarginCss,
    containerWidthCss,
    baseFontSizePx,
    compactMode,
    showStoreHeader: mergedSecCfg.showStoreHeader !== false,
    label: `${PAPER_LABELS[effectivePaper]}${!isThermal ? ` (${orientation === 'landscape' ? 'Landscape' : 'Portrait'})` : ''}`,
  };
}

/**
 * Generates shared adaptive CSS overrides so even complex ledgers/statements/reports
 * shrink & reflow cleanly onto 58mm/80mm thermal rolls or A5/A4 sheets without horizontal clipping.
 */
export function buildAdaptiveDocumentCss(profile: ResolvedDocumentPaperProfile): string {
  return `
    @page { size: ${profile.pageCssSize}; margin: ${profile.pageMarginCss}; }
    body {
      max-width: ${profile.isThermal ? profile.containerWidthCss : '100%'};
      ${profile.isThermal ? 'margin: 0 auto !important; padding: 6px 4px !important;' : ''}
      font-size: ${profile.baseFontSizePx}px !important;
    }
    ${
      profile.isThermal
        ? `
      .card, .sheet, .dossier-container, .slip {
        max-width: ${profile.containerWidthCss} !important;
        width: 100% !important;
        padding: 6px !important;
        border-width: 1px !important;
      }
      .header, .header-box, .party-grid, .grid-info, .meta-grid, .sign-grid, .sign-row, .signatures, .footer, .footer-note {
        flex-direction: column !important;
        grid-template-columns: 1fr !important;
        gap: 6px !important;
        text-align: left !important;
      }
      .kpi-grid, .kpi-strip, .summary-box, .meas-grid, .grid {
        grid-template-columns: repeat(2, 1fr) !important;
        gap: 4px !important;
      }
      table { font-size: ${profile.is58mm ? '8.5px' : '9.5px'} !important; }
      th, td { padding: 3px 2px !important; word-break: break-word; }
      .total-box, .totals-box { width: 100% !important; max-width: 100% !important; }
      `
        : ''
    }
    ${
      !profile.showStoreHeader
        ? `.store-header-block { display: none !important; }`
        : ''
    }
  `;
}
