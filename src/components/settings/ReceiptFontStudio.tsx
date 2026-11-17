import React, { useState, useRef, useEffect } from 'react';
import {
  Upload,
  Type,
  Trash2,
  Check,
  Printer,
  Sparkles,
  FileCheck,
  AlertCircle,
  HelpCircle,
  Eye,
  Sliders,
  Layers,
  Building,
  Store,
} from 'lucide-react';
import {
  StoreSettings,
  Location,
  CustomUploadedFont,
  ReceiptElementFontSettings,
  InvoiceHeaderSettings,
} from '../../types';
import {
  PRESET_RECEIPT_FONTS,
  processFontFileUpload,
  injectCustomReceiptFonts,
  resolveFontFamilyCss,
} from '../../utils/customFontManager';
import { printTestReceipt } from '../../utils/printReceipt';
import { safeImageSrc } from '../../utils/imageUtils';
import { useLiveClock, formatLiveReceiptDateTime, resolveReceiptFontSizes } from '../../utils/liveDateTime';
import { getCurrencySymbol } from '../../utils/currencyUtils';

interface ReceiptFontStudioProps {
  settings: StoreSettings;
  location?: Location;
  onUpdateSettings: (updates: Partial<StoreSettings>) => void;
  onUpdateHeader?: (updatedHeader: InvoiceHeaderSettings) => void;
  onNotify?: (msg: string) => void;
}

export const ReceiptFontStudio: React.FC<ReceiptFontStudioProps> = ({
  settings,
  location,
  onUpdateSettings,
  onUpdateHeader,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<'org' | 'branch' | 'title' | 'library'>('org');
  const [previewPaperSize, setPreviewPaperSize] = useState<'80mm' | '58mm' | 'a4'>('80mm');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [customFontNameInput, setCustomFontNameInput] = useState('');
  const [isTestPrinting, setIsTestPrinting] = useState(false);
  const [confirmDeleteFontId, setConfirmDeleteFontId] = useState<string | null>(null);
  const liveClockNow = useLiveClock();

  const customFonts = settings.customReceiptFonts || [];
  const header = settings.invoiceHeader;

  // Active configurations
  const orgFont: ReceiptElementFontSettings = header?.orgNameFont || settings.receiptOrgNameFont || {
    fontFamily: 'Playfair Display',
    fontSource: 'preset',
    fontSizePercent: 130,
    fontWeight: 'extra_bold',
    letterSpacing: '0.5px',
    textTransform: 'uppercase',
    fontStyle: 'normal',
  };

  const branchFont: ReceiptElementFontSettings = header?.branchNameFont || settings.receiptBranchNameFont || {
    fontFamily: 'Outfit',
    fontSource: 'preset',
    fontSizePercent: 85,
    fontWeight: 'normal',
    letterSpacing: '0px',
    textTransform: 'none',
    fontStyle: 'italic',
  };

  const titleFont: ReceiptElementFontSettings = header?.receiptTitleFont || settings.receiptTitleFont || {
    fontFamily: 'Cinzel',
    fontSource: 'preset',
    fontSizePercent: 110,
    fontWeight: 'extra_bold',
    letterSpacing: '1px',
    textTransform: 'uppercase',
    fontStyle: 'normal',
  };

  // Ensure all custom fonts are injected into document.head on mount & changes
  useEffect(() => {
    if (customFonts.length > 0) {
      injectCustomReceiptFonts(customFonts);
    }
  }, [customFonts]);

  const notifyUser = (msg: string) => {
    if (onNotify) onNotify(msg);
    setUploadSuccess(msg);
    setTimeout(() => setUploadSuccess(null), 3500);
  };

  // Update Org Name Font
  const updateOrgFont = (updates: Partial<ReceiptElementFontSettings>) => {
    const next: ReceiptElementFontSettings = { ...orgFont, ...updates };
    const newHeader: InvoiceHeaderSettings = {
      ...(header || ({} as any)),
      orgNameFont: next,
    };
    onUpdateSettings({
      receiptOrgNameFont: next,
      invoiceHeader: newHeader,
    });
    if (onUpdateHeader) onUpdateHeader(newHeader);
  };

  // Update Branch Name Font
  const updateBranchFont = (updates: Partial<ReceiptElementFontSettings>) => {
    const next: ReceiptElementFontSettings = { ...branchFont, ...updates };
    const newHeader: InvoiceHeaderSettings = {
      ...(header || ({} as any)),
      branchNameFont: next,
    };
    onUpdateSettings({
      receiptBranchNameFont: next,
      invoiceHeader: newHeader,
    });
    if (onUpdateHeader) onUpdateHeader(newHeader);
  };

  // Update Receipt Title Font
  const updateTitleFont = (updates: Partial<ReceiptElementFontSettings>) => {
    const next: ReceiptElementFontSettings = { ...titleFont, ...updates };
    const newHeader: InvoiceHeaderSettings = {
      ...(header || ({} as any)),
      receiptTitleFont: next,
    };
    onUpdateSettings({
      receiptTitleFont: next,
      invoiceHeader: newHeader,
    });
    if (onUpdateHeader) onUpdateHeader(newHeader);
  };

  // Handle Font File Upload
  const handleFontFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setUploadError(null);

    try {
      const fontRecord = await processFontFileUpload(file, customFontNameInput);
      const updatedList = [...customFonts.filter((f) => f.id !== fontRecord.id), fontRecord];

      onUpdateSettings({
        customReceiptFonts: updatedList,
      });

      // Reset file input & custom name
      if (fileInputRef.current) fileInputRef.current.value = '';
      setCustomFontNameInput('');

      notifyUser(`Font "${fontRecord.name}" successfully uploaded and registered!`);
    } catch (err: any) {
      setUploadError(err.message || 'Failed to process font file.');
    } finally {
      setIsUploading(false);
    }
  };

  // Remove a Custom Font
  const handleDeleteFont = (fontId: string, fontName: string) => {
    const filtered = customFonts.filter((f) => f.id !== fontId);
    onUpdateSettings({
      customReceiptFonts: filtered,
    });

    // If org or branch font was using it, revert to preset
    if (orgFont.customFontId === fontId) {
      updateOrgFont({ fontFamily: 'Playfair Display', fontSource: 'preset', customFontId: undefined });
    }
    if (branchFont.customFontId === fontId) {
      updateBranchFont({ fontFamily: 'Outfit', fontSource: 'preset', customFontId: undefined });
    }

    setConfirmDeleteFontId(null);
    notifyUser(`Font "${fontName}" removed.`);
  };

  // Test Print
  const handleTestPrint = async () => {
    if (!location) return;
    setIsTestPrinting(true);
    try {
      await printTestReceipt(settings, location);
      notifyUser('Test receipt sent to printer preview.');
    } catch (err) {
      console.error(err);
      setUploadError('Failed to launch printer window. Check browser popups.');
    } finally {
      setTimeout(() => setIsTestPrinting(false), 800);
    }
  };

  // Computed styles for live preview
  const orgFontCss = resolveFontFamilyCss(orgFont.fontFamily, customFonts, "'Playfair Display', serif");
  const branchFontCss = resolveFontFamilyCss(branchFont.fontFamily, customFonts, "'Outfit', sans-serif");
  const titleFontCss = resolveFontFamilyCss(titleFont.fontFamily, customFonts, "'Cinzel', serif");

  const brandNameText = settings.businessName?.trim() || settings.posHeading?.trim() || 'ROYAL SILK MILLS';
  const branchNameText =
    location?.branchSettings?.branchDisplayName?.trim() ||
    location?.name?.trim() ||
    '';
  const showBranchSub = Boolean(
    branchNameText && branchNameText.toLowerCase() !== brandNameText.toLowerCase()
  );
  const taglineText = header?.subTitle?.trim() || settings.tagline?.trim() || '';
  const invoiceTitleText = header?.invoiceTitle || 'TAX INVOICE';

  return (
    <div className="space-y-5">
      {/* Top Banner Header */}
      <div className="p-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-xl text-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-500/30 text-indigo-200 border border-indigo-400/30 flex items-center gap-1">
                <Type className="w-3 h-3 text-indigo-300" /> Receipt Typography Studio
              </span>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                {customFonts.length} Custom Font{customFonts.length === 1 ? '' : 's'} Active
              </span>
            </div>
            <h2 className="text-base sm:text-lg font-bold">
              Organization & Branch Name Typography
            </h2>
            <p className="text-xs text-slate-300 max-w-2xl">
              Upload custom brand font files (.ttf, .otf, .woff, .woff2) or choose from curated luxury atelier typefaces to format your company name, showroom title, and receipt badge.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTestPrint}
              disabled={isTestPrinting}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>{isTestPrinting ? 'Printing...' : 'Test Print Receipt'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Notifications */}
      {uploadSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-xl flex items-center gap-2 animate-in fade-in">
          <Check className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{uploadSuccess}</span>
        </div>
      )}

      {uploadError && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold rounded-xl flex items-center gap-2 animate-in fade-in">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{uploadError}</span>
        </div>
      )}

      {/* Main 2-Column Grid: Font Config Controls + Real-Time Thermal Receipt Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Column (7 cols): Controls & Font Library */}
        <div className="lg:col-span-7 space-y-4">
          {/* Navigation Sub-Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-slate-100 rounded-xl border border-slate-200 text-xs font-bold">
            <button
              type="button"
              onClick={() => setActiveTab('org')}
              className={`flex-1 min-w-[120px] py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'org'
                  ? 'bg-white text-indigo-700 shadow-xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building className="w-3.5 h-3.5" />
              <span>1. Brand Name (Main)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('branch')}
              className={`flex-1 min-w-[120px] py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'branch'
                  ? 'bg-white text-indigo-700 shadow-xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Store className="w-3.5 h-3.5" />
              <span>2. Branch Name (Sub)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('title')}
              className={`flex-1 min-w-[120px] py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'title'
                  ? 'bg-white text-indigo-700 shadow-xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileCheck className="w-3.5 h-3.5" />
              <span>3. Receipt Badge</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('library')}
              className={`flex-1 min-w-[120px] py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'library'
                  ? 'bg-white text-indigo-700 shadow-xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload & Library ({customFonts.length})</span>
            </button>
          </div>

          {/* TAB 1: Brand / Organization Name Typography */}
          {activeTab === 'org' && (
            <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div>
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
                    <Building className="w-4 h-4 text-indigo-600" />
                    <span>Brand Name Typography (Main Apex Title)</span>
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Always displayed as the primary top brand name ("{brandNameText}") on all receipts.
                  </p>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {orgFont.fontFamily}
                </span>
              </div>

              {/* Font Family Picker */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  Select Font Family
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto p-1 border border-slate-200 rounded-lg bg-slate-50/50">
                  {/* Curated Presets */}
                  {PRESET_RECEIPT_FONTS.map((font) => {
                    const isSelected = orgFont.fontFamily === font.family;
                    return (
                      <button
                        key={font.id}
                        type="button"
                        onClick={() =>
                          updateOrgFont({
                            fontFamily: font.family,
                            fontSource: 'preset',
                            customFontId: undefined,
                          })
                        }
                        className={`p-2.5 text-left rounded-lg border transition-all cursor-pointer ${
                          isSelected
                            ? 'border-indigo-600 bg-indigo-50/80 ring-1 ring-indigo-600'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900">{font.name}</span>
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-medium">
                            {font.category}
                          </span>
                        </div>
                        <div
                          className="mt-1 text-sm text-slate-800 truncate"
                          style={{ fontFamily: font.cssFamily }}
                        >
                          {brandNameText}
                        </div>
                      </button>
                    );
                  })}

                  {/* Uploaded Custom Fonts */}
                  {customFonts.map((cFont) => {
                    const isSelected = orgFont.fontFamily === cFont.family || orgFont.customFontId === cFont.id;
                    return (
                      <button
                        key={cFont.id}
                        type="button"
                        onClick={() =>
                          updateOrgFont({
                            fontFamily: cFont.family,
                            fontSource: 'custom',
                            customFontId: cFont.id,
                          })
                        }
                        className={`p-2.5 text-left rounded-lg border transition-all cursor-pointer ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-50/80 ring-1 ring-emerald-600'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-emerald-950 flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-emerald-600" /> {cFont.name}
                          </span>
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-bold uppercase">
                            Custom
                          </span>
                        </div>
                        <div
                          className="mt-1 text-sm text-slate-900 truncate"
                          style={{ fontFamily: `'${cFont.family}', serif` }}
                        >
                          {brandNameText}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sliders & Granular Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                {/* Size Multiplier */}
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <label className="font-semibold text-slate-700">Font Size Multiplier</label>
                    <span className="font-bold text-indigo-600 font-mono">
                      {orgFont.fontSizePercent || 130}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="100"
                    max="200"
                    step="5"
                    value={orgFont.fontSizePercent || 130}
                    onChange={(e) => updateOrgFont({ fontSizePercent: parseInt(e.target.value) })}
                    className="w-full accent-indigo-600 cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                    <span>100% (Standard)</span>
                    <span>150% (Prominent)</span>
                    <span>200% (Grand)</span>
                  </div>
                </div>

                {/* Letter Spacing */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Letter Spacing / Tracking
                  </label>
                  <select
                    value={orgFont.letterSpacing || '0.5px'}
                    onChange={(e) => updateOrgFont({ letterSpacing: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white text-slate-800 font-semibold"
                  >
                    <option value="-0.5px">Tight (-0.5px)</option>
                    <option value="0px">Normal (0px)</option>
                    <option value="0.5px">Subtle Tracking (0.5px)</option>
                    <option value="1px">Wide Tracking (1px)</option>
                    <option value="2px">Luxury Spread (2px)</option>
                    <option value="3px">Grand Atelier (3px)</option>
                  </select>
                </div>

                {/* Font Weight */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">Font Weight</label>
                  <select
                    value={orgFont.fontWeight || 'extra_bold'}
                    onChange={(e) => updateOrgFont({ fontWeight: e.target.value as any })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white text-slate-800 font-semibold"
                  >
                    <option value="normal">Normal (400)</option>
                    <option value="500">Medium (500)</option>
                    <option value="600">Semi-Bold (600)</option>
                    <option value="bold">Bold (700)</option>
                    <option value="extra_bold">Extra-Bold / Black (900)</option>
                  </select>
                </div>

                {/* Text Transform / Casing */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">Text Casing</label>
                  <select
                    value={orgFont.textTransform || 'uppercase'}
                    onChange={(e) => updateOrgFont({ textTransform: e.target.value as any })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white text-slate-800 font-semibold"
                  >
                    <option value="uppercase">UPPERCASE (ALL CAPS)</option>
                    <option value="capitalize">Title Case (Capitalize)</option>
                    <option value="none">As Typed (Exact Text)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: Branch Name / Sub-Heading Typography */}
          {activeTab === 'branch' && (
            <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div>
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
                    <Store className="w-4 h-4 text-indigo-600" />
                    <span>Branch Sub-Heading Typography</span>
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Printed directly beneath the apex brand name as the branch showroom sub-heading.
                  </p>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {branchFont.fontFamily}
                </span>
              </div>

              {/* Font Family Picker */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  Select Branch Sub-Heading Font
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto p-1 border border-slate-200 rounded-lg bg-slate-50/50">
                  {PRESET_RECEIPT_FONTS.map((font) => {
                    const isSelected = branchFont.fontFamily === font.family;
                    return (
                      <button
                        key={font.id}
                        type="button"
                        onClick={() =>
                          updateBranchFont({
                            fontFamily: font.family,
                            fontSource: 'preset',
                            customFontId: undefined,
                          })
                        }
                        className={`p-2.5 text-left rounded-lg border transition-all cursor-pointer ${
                          isSelected
                            ? 'border-indigo-600 bg-indigo-50/80 ring-1 ring-indigo-600'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900">{font.name}</span>
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-medium">
                            {font.category}
                          </span>
                        </div>
                        <div
                          className="mt-1 text-xs text-slate-700 italic truncate"
                          style={{ fontFamily: font.cssFamily }}
                        >
                          {branchNameText}
                        </div>
                      </button>
                    );
                  })}

                  {/* Uploaded Custom Fonts */}
                  {customFonts.map((cFont) => {
                    const isSelected = branchFont.fontFamily === cFont.family || branchFont.customFontId === cFont.id;
                    return (
                      <button
                        key={cFont.id}
                        type="button"
                        onClick={() =>
                          updateBranchFont({
                            fontFamily: cFont.family,
                            fontSource: 'custom',
                            customFontId: cFont.id,
                          })
                        }
                        className={`p-2.5 text-left rounded-lg border transition-all cursor-pointer ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-50/80 ring-1 ring-emerald-600'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-emerald-950 flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-emerald-600" /> {cFont.name}
                          </span>
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-bold uppercase">
                            Custom
                          </span>
                        </div>
                        <div
                          className="mt-1 text-xs text-slate-900 truncate"
                          style={{ fontFamily: `'${cFont.family}', serif` }}
                        >
                          {branchNameText}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sliders & Granular Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <label className="font-semibold text-slate-700">Font Size Multiplier</label>
                    <span className="font-bold text-indigo-600 font-mono">
                      {branchFont.fontSizePercent || 85}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="70"
                    max="140"
                    step="5"
                    value={branchFont.fontSizePercent || 85}
                    onChange={(e) => updateBranchFont({ fontSizePercent: parseInt(e.target.value) })}
                    className="w-full accent-indigo-600 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">Italic Style</label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => updateBranchFont({ fontStyle: 'italic' })}
                      className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold border transition-colors ${
                        branchFont.fontStyle === 'italic'
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      Italic
                    </button>
                    <button
                      type="button"
                      onClick={() => updateBranchFont({ fontStyle: 'normal' })}
                      className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold border transition-colors ${
                        branchFont.fontStyle === 'normal'
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      Normal (Upright)
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: Receipt Title Badge Typography */}
          {activeTab === 'title' && (
            <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div>
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
                    <FileCheck className="w-4 h-4 text-indigo-600" />
                    <span>Receipt Badge / Title Typography</span>
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Controls typography for document classification badge (e.g. "{invoiceTitleText}").
                  </p>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {titleFont.fontFamily}
                </span>
              </div>

              {/* Font Family Picker */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  Select Badge Font Family
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto p-1 border border-slate-200 rounded-lg bg-slate-50/50">
                  {PRESET_RECEIPT_FONTS.map((font) => {
                    const isSelected = titleFont.fontFamily === font.family;
                    return (
                      <button
                        key={font.id}
                        type="button"
                        onClick={() =>
                          updateTitleFont({
                            fontFamily: font.family,
                            fontSource: 'preset',
                            customFontId: undefined,
                          })
                        }
                        className={`p-2.5 text-left rounded-lg border transition-all cursor-pointer ${
                          isSelected
                            ? 'border-indigo-600 bg-indigo-50/80 ring-1 ring-indigo-600'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900">{font.name}</span>
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-medium">
                            {font.category}
                          </span>
                        </div>
                        <div
                          className="mt-1 text-xs text-slate-800 font-bold uppercase truncate"
                          style={{ fontFamily: font.cssFamily }}
                        >
                          {invoiceTitleText}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Size & Spacing */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <label className="font-semibold text-slate-700">Badge Font Size</label>
                    <span className="font-bold text-indigo-600 font-mono">
                      {titleFont.fontSizePercent || 110}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="90"
                    max="150"
                    step="5"
                    value={titleFont.fontSizePercent || 110}
                    onChange={(e) => updateTitleFont({ fontSizePercent: parseInt(e.target.value) })}
                    className="w-full accent-indigo-600 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">Letter Spacing</label>
                  <select
                    value={titleFont.letterSpacing || '1px'}
                    onChange={(e) => updateTitleFont({ letterSpacing: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white text-slate-800 font-semibold"
                  >
                    <option value="0px">Standard (0px)</option>
                    <option value="0.5px">Subtle (0.5px)</option>
                    <option value="1px">Spaced (1px)</option>
                    <option value="2px">Wide Spaced (2px)</option>
                    <option value="3px">Extra Wide (3px)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: Font File Upload & Library */}
          {activeTab === 'library' && (
            <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-4">
              <div className="border-b border-slate-100 pb-2.5">
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
                  <Upload className="w-4 h-4 text-indigo-600" />
                  <span>Upload Custom Brand Font</span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  Upload TrueType (.ttf), OpenType (.otf), or Web fonts (.woff, .woff2). Base64 encoded for instant, 100% offline print reliability.
                </p>
              </div>

              {/* Upload Dropzone */}
              <div className="p-5 border-2 border-dashed border-indigo-200 hover:border-indigo-400 bg-indigo-50/40 hover:bg-indigo-50/80 rounded-xl text-center transition-all">
                <input
                  type="file"
                  ref={fileInputRef}
                  accept=".ttf,.otf,.woff,.woff2"
                  onChange={handleFontFileSelected}
                  className="hidden"
                  id="receipt-font-file-input"
                />

                <div className="max-w-md mx-auto space-y-3">
                  <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center mx-auto">
                    <Type className="w-5 h-5" />
                  </div>

                  <div>
                    <label
                      htmlFor="receipt-font-file-input"
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-lg shadow-sm cursor-pointer inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{isUploading ? 'Processing Font...' : 'Select Font File (.ttf, .otf, .woff)'}</span>
                    </label>
                    <p className="text-[10px] text-slate-500 mt-1.5">
                      Recommended: Display, Script, or Roman Serifs under 2.5MB
                    </p>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <input
                      type="text"
                      placeholder="Optional Display Label (e.g. Royal Silk Atelier)"
                      value={customFontNameInput}
                      onChange={(e) => setCustomFontNameInput(e.target.value)}
                      className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900 text-xs bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                </div>
              </div>

              {/* Uploaded Fonts List */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                  <span>Registered Custom Fonts ({customFonts.length})</span>
                </div>

                {customFonts.length === 0 ? (
                  <div className="p-6 text-center border border-slate-100 rounded-xl bg-slate-50 text-slate-500 text-xs">
                    No custom font files uploaded yet. Upload your brand typeface above to use on sales receipts.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {customFonts.map((f) => (
                      <div
                        key={f.id}
                        className="p-3 bg-white border border-slate-200 rounded-xl flex items-center justify-between gap-3 shadow-2xs"
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-900 truncate">{f.name}</span>
                            <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 uppercase">
                              {f.format}
                            </span>
                            <span className="text-[9px] text-slate-400 font-mono">
                              {(f.fileSizeBytes / 1024).toFixed(0)} KB
                            </span>
                          </div>
                          <div
                            className="text-base text-slate-800 tracking-wide truncate"
                            style={{ fontFamily: `'${f.family}', serif` }}
                          >
                            {brandNameText}{showBranchSub ? ` • ${branchNameText}` : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              updateOrgFont({
                                fontFamily: f.family,
                                fontSource: 'custom',
                                customFontId: f.id,
                              });
                              notifyUser(`Applied "${f.name}" to Organization Name!`);
                            }}
                            className="px-2.5 py-1 text-[10px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-md transition-colors cursor-pointer"
                          >
                            Use as Org
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              updateBranchFont({
                                fontFamily: f.family,
                                fontSource: 'custom',
                                customFontId: f.id,
                              });
                              notifyUser(`Applied "${f.name}" to Branch Name!`);
                            }}
                            className="px-2.5 py-1 text-[10px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-md transition-colors cursor-pointer"
                          >
                            Use as Branch
                          </button>
                          {confirmDeleteFontId === f.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteFont(f.id, f.name)}
                                className="px-2 py-1 text-[10px] font-bold bg-rose-600 hover:bg-rose-700 text-white rounded-md cursor-pointer"
                              >
                                Remove
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteFontId(null)}
                                className="px-2 py-1 text-[10px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-md cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteFontId(f.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md hover:bg-rose-50 transition-colors cursor-pointer"
                              title="Delete font"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Column (5 cols): Live Thermal Receipt Header Preview */}
        <div className="lg:col-span-5 space-y-3">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 text-white">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-3">
              <div className="flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-indigo-400" />
                <span className="text-xs font-bold tracking-wide">Live Thermal Output Preview</span>
              </div>
              <div className="flex items-center gap-1 bg-slate-800 p-0.5 rounded-lg text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setPreviewPaperSize('80mm')}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    previewPaperSize === '80mm' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  80mm
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewPaperSize('58mm')}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    previewPaperSize === '58mm' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  58mm
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewPaperSize('a4')}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    previewPaperSize === 'a4' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  A4
                </button>
              </div>
            </div>

            {/* Simulated Paper Roll */}
            {(() => {
              const studioFontSizes = resolveReceiptFontSizes(settings, location, previewPaperSize);
              const safeLogo = safeImageSrc(settings.printerLogoUrl);
              return (
            <div className="overflow-y-auto max-h-[540px] p-2 flex justify-center bg-slate-950/70 rounded-xl border border-slate-800">
              <div
                className="bg-white text-black font-mono shadow-2xl p-4 transition-all duration-200"
                style={{
                  width: previewPaperSize === '58mm' ? '240px' : previewPaperSize === 'a4' ? '330px' : '285px',
                  fontSize: `${studioFontSizes.basePx}px`,
                  lineHeight: 1.35,
                }}
              >
                {/* Logo Preview */}
                {safeLogo && (
                  <div className="text-center mb-2">
                    <img
                      src={safeLogo}
                      alt="Logo"
                      className="inline-block max-h-11 max-w-[120px] object-contain filter grayscale contrast-150"
                    />
                  </div>
                )}

                {/* Header Container */}
                <div style={{ textAlign: (header?.headerAlignment as any) || 'center' }}>
                  {/* Badge */}
                  <div className="mb-1.5">
                    <span
                      className="inline-block border border-black px-2 py-0.5 uppercase"
                      style={{
                        fontFamily: titleFontCss,
                        fontSize: `${titleFont.fontSizePercent || 110}%`,
                        letterSpacing: titleFont.letterSpacing || '1px',
                        fontWeight: titleFont.fontWeight === 'normal' ? 400 : 800,
                      }}
                    >
                      {invoiceTitleText}
                    </span>
                  </div>

                  {header?.customWelcomeMessage && (
                    <div className="text-[10px] font-bold mb-1 tracking-wide">
                      {header.customWelcomeMessage}
                    </div>
                  )}

                  {/* 1. BRAND NAME (ALWAYS APEX MAIN TITLE) */}
                  <div
                    className="leading-tight mb-0.5 text-black"
                    style={{
                      fontFamily: orgFontCss,
                      fontSize: `${orgFont.fontSizePercent || 130}%`,
                      letterSpacing: orgFont.letterSpacing || '0.5px',
                      textTransform: orgFont.textTransform || 'uppercase',
                      fontStyle: orgFont.fontStyle || 'normal',
                      fontWeight:
                        orgFont.fontWeight === 'normal'
                          ? 400
                          : orgFont.fontWeight === '500'
                          ? 500
                          : orgFont.fontWeight === '600'
                          ? 600
                          : orgFont.fontWeight === 'bold'
                          ? 700
                          : 900,
                    }}
                  >
                    {brandNameText}
                  </div>

                  {/* 2. BRANCH NAME AS SUB-HEADING */}
                  {showBranchSub && (
                    <div
                      className="mt-0.5 text-slate-800"
                      style={{
                        fontFamily: branchFontCss,
                        fontSize: `${branchFont.fontSizePercent || 85}%`,
                        letterSpacing: branchFont.letterSpacing || '0px',
                        textTransform: branchFont.textTransform || 'none',
                        fontStyle: branchFont.fontStyle || 'italic',
                        fontWeight: branchFont.fontWeight === 'bold' ? 700 : 400,
                      }}
                    >
                      {branchNameText}
                    </div>
                  )}

                  {/* Optional Tagline */}
                  {taglineText && (
                    <div className="text-[9px] text-slate-600 mt-0.5 italic">
                      {taglineText}
                    </div>
                  )}

                  {/* Showroom Address & Tax ID */}
                  <div className="text-[9.5px] mt-1 text-slate-800">
                    {location?.address || settings.address || '48 Silk Weaver Street, Fashion District'}
                  </div>
                  <div className="text-[9.5px] text-slate-800">
                    <span>Tax ID: <strong>{location?.taxNumber || settings.gstinTaxId || 'TX-99201-A'}</strong></span>
                    <span className="ml-1.5">Ph: {location?.phone || settings.phone || '+1 (555) 234-8905'}</span>
                  </div>
                </div>

                {/* Divider Line */}
                <div
                  className="my-2 border-b"
                  style={{
                    borderColor: '#000',
                    borderBottomStyle: (header?.headerBorderBottom as any) || 'dashed',
                  }}
                />

                {/* Live Date & Time Row */}
                <div
                  className="flex justify-between text-slate-700"
                  style={{ fontSize: `${resolveReceiptFontSizes(settings, location, previewPaperSize).metaPx}px` }}
                >
                  <span>Bill No: <strong>INV-2026-0891</strong></span>
                  <span>{formatLiveReceiptDateTime(liveClockNow)}</span>
                </div>
                <div className="flex justify-between text-[9px] text-slate-600 mb-1.5">
                  <span>Terminal: Counter 01</span>
                  <span>Cashier: Admin</span>
                </div>

                {/* Table Simulation */}
                <table
                  className="w-full border-t border-b border-dashed border-black my-1"
                  style={{ fontSize: `${resolveReceiptFontSizes(settings, location, previewPaperSize).tablePx}px` }}
                >
                  <thead>
                    <tr className="border-b border-black">
                      <th className="text-left py-0.5">ITEM</th>
                      <th className="text-right py-0.5">QTY</th>
                      <th className="text-right py-0.5">RATE</th>
                      <th className="text-right py-0.5">NET</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="py-0.5 font-bold">Pure Mulberry Silk</td>
                      <td className="text-right">3.5m</td>
                      <td className="text-right">45.00</td>
                      <td className="text-right font-bold">157.50</td>
                    </tr>
                    <tr>
                      <td className="py-0.5 font-bold">French Linen Voile</td>
                      <td className="text-right">2.0m</td>
                      <td className="text-right">28.00</td>
                      <td className="text-right font-bold">56.00</td>
                    </tr>
                  </tbody>
                </table>

                {/* Totals Simulation */}
                <div
                  className="flex justify-between font-black pt-1 border-t border-black"
                  style={{ fontSize: `${resolveReceiptFontSizes(settings, location, previewPaperSize).totalsPx}px` }}
                >
                  <span>TOTAL PAYABLE</span>
                  <span>{getCurrencySymbol(settings)} 213.50</span>
                </div>

                {/* Footer Note */}
                <div className="mt-3 pt-1 text-[8.5px] text-center text-slate-700 border-t border-dashed border-black">
                  *** THANK YOU FOR VISITING • VISIT AGAIN ***
                </div>
              </div>
            </div>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
};
