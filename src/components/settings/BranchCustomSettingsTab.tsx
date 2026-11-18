import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Location, BranchCustomSettings, ReceiptFontWeightLevel, ReceiptPartKey, DocumentSectionPaperConfig } from '../../types';
import { DOCUMENT_PAPER_SECTIONS } from '../../utils/documentPaperUtils';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  MapPin,
  Receipt,
  Store,
  RotateCcw,
  CheckCircle2,
  Printer,
  FileText,
  Sliders,
  Check,
  Building2,
  ArrowRightLeft,
  ChevronDown,
  Info,
  ShieldCheck,
  Sparkles,
  Phone,
  Mail,
  Compass,
} from 'lucide-react';
import { printTestReceipt, getPartStyle, RECEIPT_WEIGHT_MAP } from '../../utils/printReceipt';
import { PRESET_RECEIPT_FONTS, resolveFontFamilyCss, getOrgNameFontCssStyle } from '../../utils/customFontManager';
import { extractCleanBranchCode } from '../../utils/invoiceNumberUtils';
import { useLiveClock, formatLiveReceiptDateTime, resolveReceiptFontSizes } from '../../utils/liveDateTime';
import { RECEIPT_ELEMENTS } from './SettingsManager';

interface BranchCustomSettingsTabProps {
  onNotify?: (msg: string) => void;
}

export const BranchCustomSettingsTab: React.FC<BranchCustomSettingsTabProps> = ({ onNotify }) => {
  const {
    locations,
    currentLocation,
    setCurrentLocationId,
    updateLocation,
    storeSettings,
  } = useApp();

  const currency = getCurrencySymbol(storeSettings);

  // Selected branch to configure
  const [selectedBranchId, setSelectedBranchId] = useState<string>(currentLocation.id || locations[0]?.id || 'loc_main');
  const [activeSubTab, setActiveSubTab] = useState<'receipt' | 'profile' | 'cross_branch'>('receipt');
  const [previewPaper, setPreviewPaper] = useState<'80mm' | '58mm'>('80mm');
  const [isTestPrinting, setIsTestPrinting] = useState<boolean>(false);
  const [elementFilter, setElementFilter] = useState<string>('all');
  const liveClockNow = useLiveClock();

  const selectedLoc = locations.find((l) => l.id === selectedBranchId) || currentLocation || locations[0];
  const bSettings: BranchCustomSettings = selectedLoc?.branchSettings || {};

  const handleUpdateBranchSettings = (updates: Partial<BranchCustomSettings>) => {
    if (!selectedLoc) return;
    const merged: BranchCustomSettings = {
      ...bSettings,
      ...updates,
    };
    updateLocation(selectedLoc.id, {
      branchSettings: merged,
    });
    if (onNotify) {
      onNotify(`Settings saved for branch: ${selectedLoc.name}`);
    }
  };

  const handleToggleUseCustomProfile = (enabled: boolean) => {
    handleUpdateBranchSettings({
      useCustomReceiptProfile: enabled,
      // If enabling for first time, populate sensible defaults from location data
      branchDisplayName: bSettings.branchDisplayName || selectedLoc.name,
      branchReceiptTitle: bSettings.branchReceiptTitle || `${selectedLoc.name.toUpperCase()} TAX INVOICE`,
      branchAddress: bSettings.branchAddress || selectedLoc.address,
      branchPhone: bSettings.branchPhone || selectedLoc.phone,
      branchTaxNumber: bSettings.branchTaxNumber || selectedLoc.taxNumber,
      branchReturnPolicyNote:
        bSettings.branchReturnPolicyNote ||
        'Exchanges accepted within 7 days at ANY of our brand branches with this original receipt.',
      allowCrossBranchReturns: bSettings.allowCrossBranchReturns !== false,
      autoRestockReturnedGoods: bSettings.autoRestockReturnedGoods !== false,
    });
  };

  const handleTestPrint = () => {
    if (!selectedLoc) return;
    setIsTestPrinting(true);
    try {
      const ok = printTestReceipt(storeSettings, selectedLoc);
      if (ok && onNotify) {
        onNotify(`Test receipt sent for branch "${selectedLoc.name}".`);
      }
    } finally {
      setTimeout(() => setIsTestPrinting(false), 1200);
    }
  };

  const filteredElements = RECEIPT_ELEMENTS.filter((elem) => {
    if (elementFilter === 'all') return true;
    return elem.category === elementFilter;
  });

  return (
    <div className="space-y-5">
      {/* Branch Selector Header Bar */}
      <div className="p-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-xl text-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-500/30 text-indigo-200 border border-indigo-400/30">
                Branch-Level Customization
              </span>
              {selectedLoc?.id === currentLocation.id && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/30 text-emerald-200 border border-emerald-400/30 flex items-center gap-1">
                  <Check className="w-3 h-3" /> Active Terminal Branch
                </span>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-bold">
              Custom Settings for: <span className="text-indigo-200">{selectedLoc?.name}</span>
            </h2>
            <p className="text-xs text-slate-300">
              Customize branch-wise receipt formats, local contact information, state GSTINs, and cross-branch exchange rules.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-slate-300">Select Branch:</label>
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs font-bold focus:ring-2 focus:ring-indigo-400 focus:outline-none"
            >
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name} ({loc.code})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Sub-tab Navigation */}
        <div className="flex items-center gap-2 mt-4 pt-3 border-t border-slate-800 text-xs">
          <button
            type="button"
            onClick={() => setActiveSubTab('receipt')}
            className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'receipt'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Branch Receipt Profile</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('cross_branch')}
            className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'cross_branch'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Cross-Branch Exchange Rules</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('profile')}
            className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'profile'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Branch Details & State GST</span>
          </button>
        </div>
      </div>

      {/* SUBTAB 1: BRANCH RECEIPT PROFILE */}
      {activeSubTab === 'receipt' && (
        <div className="space-y-5">
          {/* Custom Profile Activation Toggle */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-900 text-sm">
                  Distribute Custom Receipt Profile for {selectedLoc?.name}
                </span>
                {bSettings.useCustomReceiptProfile ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-100 text-indigo-800">
                    Custom Profile Active
                  </span>
                ) : (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                    Inheriting Global Organization Settings
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                When enabled, receipts printed at this branch will use custom branch branding, local return policies, and tailored boldness settings.
              </p>
            </div>

            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={!!bSettings.useCustomReceiptProfile}
                onChange={(e) => handleToggleUseCustomProfile(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
            </label>
          </div>

          {!bSettings.useCustomReceiptProfile ? (
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 text-xs text-amber-900 flex items-start gap-3">
              <Info className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Currently Inheriting Global Organization Defaults</p>
                <p className="text-amber-800 mt-0.5">
                  This branch is currently printing receipts with enterprise global settings ({storeSettings.businessName}, Global GSTIN: {storeSettings.gstinTaxId}).
                  To distribute branch-wise receipts with local address, custom branch header, and branch-specific bolding, switch the toggle above to <strong>Enable Custom Receipt Profile</strong>.
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left Column: Form Controls */}
              <div className="lg:col-span-7 space-y-4">
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3 text-xs">
                  <h3 className="font-bold text-slate-900 uppercase tracking-wide text-xs flex items-center gap-1.5">
                    <Receipt className="w-4 h-4 text-indigo-600" />
                    <span>Branch Receipt Header & Contact Text</span>
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Branch Receipt Title (Top Header)</label>
                      <input
                        type="text"
                        value={bSettings.branchReceiptTitle || ''}
                        onChange={(e) => handleUpdateBranchSettings({ branchReceiptTitle: e.target.value })}
                        placeholder="e.g. TAX INVOICE - BANDRA WEST SHOWROOM"
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:ring-2 focus:ring-indigo-500 focus:outline-none uppercase"
                      />
                    </div>

                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        Branch Code (Used on Receipts &amp; CSV) *
                      </label>
                      <input
                        type="text"
                        value={selectedLoc.code}
                        onChange={(e) => updateLocation(selectedLoc.id, { code: e.target.value.toUpperCase() })}
                        placeholder="e.g. MFS-01"
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono uppercase text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      />
                      <span className="text-[10px] text-slate-500 mt-0.5 block">
                        Active receipt &amp; CSV short code: <strong>{extractCleanBranchCode(selectedLoc)}</strong>
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Branch Sub-Heading / Showroom Name (Printed below Brand Name)
                    </label>
                    <input
                      type="text"
                      value={bSettings.branchDisplayName || ''}
                      onChange={(e) => handleUpdateBranchSettings({ branchDisplayName: e.target.value })}
                      placeholder="e.g. Galleria Luxury Boutique / Flagship Showroom"
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      Always appears directly underneath the apex enterprise Brand Name ({storeSettings.businessName || 'ROYAL SILK MILLS'}).
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        Branch Sub-Heading Typography Font
                      </label>
                      <select
                        value={bSettings.branchNameFont?.fontFamily || 'Outfit'}
                        onChange={(e) => {
                          const currentFont = bSettings.branchNameFont || {
                            fontFamily: 'Outfit',
                            fontSource: 'preset',
                            fontSizePercent: 120,
                            fontWeight: 'bold',
                            letterSpacing: '0.5px',
                            textTransform: 'uppercase',
                          };
                          handleUpdateBranchSettings({
                            branchNameFont: {
                              ...currentFont,
                              fontFamily: e.target.value,
                              fontSource: (storeSettings.customReceiptFonts || []).some(
                                (cf) => cf.family === e.target.value
                              )
                                ? 'custom'
                                : 'preset',
                            },
                          });
                        }}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-slate-900 font-semibold text-xs bg-white focus:ring-2 focus:ring-indigo-500"
                      >
                        <optgroup label="✨ Curated Presets">
                          {PRESET_RECEIPT_FONTS.map((f) => (
                            <option key={f.id} value={f.family}>
                              {f.name}
                            </option>
                          ))}
                        </optgroup>
                        {(storeSettings.customReceiptFonts || []).length > 0 && (
                          <optgroup label="📁 Custom Brand Fonts">
                            {(storeSettings.customReceiptFonts || []).map((cf) => (
                              <option key={cf.id} value={cf.family}>
                                ★ {cf.name} (Custom)
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </div>

                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        Header Text Casing
                      </label>
                      <select
                        value={bSettings.branchNameFont?.textTransform || 'uppercase'}
                        onChange={(e) => {
                          const currentFont = bSettings.branchNameFont || {
                            fontFamily: 'Outfit',
                            fontSource: 'preset',
                            fontSizePercent: 120,
                            fontWeight: 'bold',
                          };
                          handleUpdateBranchSettings({
                            branchNameFont: {
                              ...currentFont,
                              textTransform: e.target.value as any,
                            },
                          });
                        }}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-slate-900 font-semibold text-xs bg-white focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="uppercase">ALL UPPERCASE</option>
                        <option value="capitalize">Capitalize (Title Case)</option>
                        <option value="none">As Typed (Exact Text)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Branch Phone (Receipt)</label>
                      <input
                        type="text"
                        value={bSettings.branchPhone || ''}
                        onChange={(e) => handleUpdateBranchSettings({ branchPhone: e.target.value })}
                        placeholder="+1 (555) 234-8903"
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900 font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Branch State GSTIN / Tax ID</label>
                      <input
                        type="text"
                        value={bSettings.branchTaxNumber || ''}
                        onChange={(e) => handleUpdateBranchSettings({ branchTaxNumber: e.target.value.toUpperCase() })}
                        placeholder="27AAACR1234F1Z5"
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900 font-mono uppercase focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">Branch Physical Address on Receipt</label>
                    <textarea
                      rows={2}
                      value={bSettings.branchAddress || ''}
                      onChange={(e) => handleUpdateBranchSettings({ branchAddress: e.target.value })}
                      placeholder="Suite 405, 4th Floor, Galleria Luxury Mall..."
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Branch Return & Exchange Policy Note on Receipt *
                    </label>
                    <textarea
                      rows={2}
                      value={bSettings.branchReturnPolicyNote || ''}
                      onChange={(e) => handleUpdateBranchSettings({ branchReturnPolicyNote: e.target.value })}
                      placeholder="Exchanges accepted at ANY of our branches nationwide within 7 days with this bill."
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                    <span className="text-[10px] text-slate-400 mt-0.5 block">
                      Printed prominently at the bottom of customer receipts distributed from this branch.
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Welcome Message</label>
                      <input
                        type="text"
                        value={bSettings.branchWelcomeMessage || ''}
                        onChange={(e) => handleUpdateBranchSettings({ branchWelcomeMessage: e.target.value })}
                        placeholder="*** WELCOME TO ROYAL SILK MILLS ***"
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Thank You Note</label>
                      <input
                        type="text"
                        value={bSettings.branchThankYouMessage || ''}
                        onChange={(e) => handleUpdateBranchSettings({ branchThankYouMessage: e.target.value })}
                        placeholder="*** THANK YOU FOR VISITING ***"
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Paper Roll & Thermal Font Density */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3 text-xs">
                  <h3 className="font-bold text-slate-900 uppercase tracking-wide text-xs flex items-center gap-1.5">
                    <Sliders className="w-4 h-4 text-indigo-600" />
                    <span>Hardware Printer Roll & Contrast Density</span>
                  </h3>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Receipt Paper Size</label>
                      <select
                        value={bSettings.branchPaperSize || 'thermal_80mm'}
                        onChange={(e) => handleUpdateBranchSettings({ branchPaperSize: e.target.value as any })}
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      >
                        <option value="thermal_80mm">80mm Thermal (Standard POS Roll)</option>
                        <option value="thermal_58mm">58mm Thermal (Compact Mobile / Desk)</option>
                        <option value="a4_standard">A4 Laser / Desktop Invoice</option>
                        <option value="a5_landscape">A5 Half Sheet</option>
                      </select>
                    </div>

                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        Base Font Weight (Faded Text Fix)
                      </label>
                      <select
                        value={bSettings.branchFontWeight || 'bold'}
                        onChange={(e) => handleUpdateBranchSettings({ branchFontWeight: e.target.value as any })}
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900 font-bold focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      >
                        <option value="normal">Normal (400)</option>
                        <option value="medium">Medium (600)</option>
                        <option value="bold">Bold (700) [Recommended]</option>
                        <option value="extra_bold">Extra Bold (900 - High Contrast)</option>
                      </select>
                    </div>
                  </div>

                  {/* Branch Document Section Paper Overrides (RV, Ledgers, Reports, Debit Notes) */}
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <span className="text-[11px] font-bold text-slate-700 block">
                      Branch Document Section Paper Overrides (RV, Ledgers, Reports, Operations)
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {DOCUMENT_PAPER_SECTIONS.map((sec) => {
                        const cur = bSettings.branchDocumentPaperSettings?.[sec.key] || { paperSize: 'inherit' as const };
                        return (
                          <div key={sec.key} className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-slate-800 truncate">
                              <span className="font-mono text-[10px] font-bold text-indigo-700 mr-1">[{sec.shortCode}]</span>
                              {sec.title}
                            </span>
                            <select
                              value={cur.paperSize}
                              onChange={(e) => {
                                const val = e.target.value as DocumentSectionPaperConfig['paperSize'];
                                handleUpdateBranchSettings({
                                  branchDocumentPaperSettings: {
                                    ...(bSettings.branchDocumentPaperSettings || {}),
                                    [sec.key]: { ...cur, paperSize: val },
                                  },
                                });
                              }}
                              className="px-2 py-1 border border-slate-300 rounded text-[11px] font-semibold bg-white text-slate-900 shrink-0"
                            >
                              <option value="inherit">Inherit Global</option>
                              <option value="thermal_80mm">Thermal 80mm</option>
                              <option value="thermal_58mm">Thermal 58mm</option>
                              <option value="a4_standard">A4 Sheet</option>
                              <option value="a5_landscape">A5 Half</option>
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Per-Branch Font Size px Overrides */}
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-700">
                        Branch Receipt Font Size Overrides (px)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateBranchSettings({
                            branchBaseFontSizePx: undefined,
                            branchTableFontSizePx: undefined,
                            branchMetaFontSizePx: undefined,
                            branchTotalsFontSizePx: undefined,
                          })
                        }
                        className="text-[10px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                      >
                        Inherit Global Auto
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { key: 'branchBaseFontSizePx', label: 'Base Body', fallback: storeSettings.receiptBaseFontSizePx ?? 11, min: 8, max: 18 },
                        { key: 'branchTableFontSizePx', label: 'Items Table', fallback: storeSettings.receiptTableFontSizePx ?? 10, min: 8, max: 16 },
                        { key: 'branchMetaFontSizePx', label: 'Meta / Time', fallback: storeSettings.receiptMetaFontSizePx ?? 10, min: 8, max: 16 },
                        { key: 'branchTotalsFontSizePx', label: 'Grand Total', fallback: storeSettings.receiptTotalsFontSizePx ?? 13, min: 10, max: 22 },
                      ].map((f) => {
                        const val = (bSettings as any)[f.key] ?? f.fallback;
                        return (
                          <div key={f.key} className="p-2 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                            <div className="flex justify-between text-[10px] font-bold text-slate-700">
                              <span>{f.label}</span>
                              <span className="font-mono text-indigo-700">{val}px</span>
                            </div>
                            <input
                              type="range"
                              min={f.min}
                              max={f.max}
                              step={0.5}
                              value={val}
                              onChange={(e) =>
                                handleUpdateBranchSettings({ [f.key]: Number(e.target.value) } as Partial<BranchCustomSettings>)
                              }
                              className="w-full accent-indigo-600 cursor-pointer"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Test Print Action */}
                  <div className="pt-2 flex items-center justify-between border-t border-slate-100">
                    <span className="text-[11px] text-slate-500">
                      Check your physical thermal printout for clarity:
                    </span>
                    <button
                      type="button"
                      onClick={handleTestPrint}
                      disabled={isTestPrinting}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>{isTestPrinting ? 'Printing Test...' : 'Test Print Branch Receipt'}</span>
                    </button>
                  </div>
                </div>

                {/* Granular 31-Part Visibility & Bold Overrides for this Branch */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <div>
                      <h3 className="font-bold text-slate-900 text-xs">
                        Branch Element Visibility & Bolding ({RECEIPT_ELEMENTS.length} Parts)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Customize what prints and the bold density for each section on this branch's receipts.
                      </p>
                    </div>

                    <div className="flex items-center gap-1">
                      {['all', 'header', 'table', 'totals', 'footer'].map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setElementFilter(cat)}
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase transition-colors ${
                            elementFilter === cat
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
                    {filteredElements.map((elem) => {
                      const branchStyles = bSettings.branchReceiptPartStyles || {};
                      const pref = branchStyles[elem.key] || {
                        visible: true,
                        fontWeight: elem.defaultWeight,
                      };

                      const isVisible = pref.visible !== false;
                      const weight = pref.fontWeight || elem.defaultWeight;

                      return (
                        <div
                          key={elem.key}
                          className="p-2.5 rounded-lg border border-slate-200 hover:border-slate-300 bg-slate-50/50 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={isVisible}
                              onChange={(e) => {
                                const nextStyles = {
                                  ...branchStyles,
                                  [elem.key]: {
                                    visible: e.target.checked,
                                    fontWeight: weight,
                                  },
                                };
                                handleUpdateBranchSettings({ branchReceiptPartStyles: nextStyles });
                              }}
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <div>
                              <span className={`font-semibold text-xs ${isVisible ? 'text-slate-900' : 'text-slate-400 line-through'}`}>
                                {elem.label}
                              </span>
                              <span className="text-[10px] text-slate-400 block">{elem.desc}</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1">
                            <select
                              value={weight}
                              disabled={!isVisible}
                              onChange={(e) => {
                                const nextStyles = {
                                  ...branchStyles,
                                  [elem.key]: {
                                    visible: isVisible,
                                    fontWeight: e.target.value as ReceiptFontWeightLevel,
                                  },
                                };
                                handleUpdateBranchSettings({ branchReceiptPartStyles: nextStyles });
                              }}
                              className="text-[11px] font-bold border border-slate-300 rounded px-2 py-1 bg-white text-slate-800 focus:ring-1 focus:ring-indigo-500 disabled:opacity-40"
                            >
                              <option value="normal">Normal</option>
                              <option value="medium">Medium</option>
                              <option value="bold">Bold</option>
                              <option value="extra_bold">Extra Bold</option>
                            </select>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right Column: Live Branch Receipt Preview */}
              <div className="lg:col-span-5 space-y-3">
                <div className="bg-slate-900 text-white p-3 rounded-xl flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Printer className="w-4 h-4 text-indigo-400" />
                    <span className="font-bold text-xs uppercase tracking-wide">
                      Live Thermal Preview ({previewPaper})
                    </span>
                  </div>
                  <div className="flex items-center gap-1 bg-slate-800 p-0.5 rounded-lg text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setPreviewPaper('80mm')}
                      className={`px-2 py-0.5 rounded ${previewPaper === '80mm' ? 'bg-indigo-600 text-white' : 'text-slate-400'}`}
                    >
                      80mm
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewPaper('58mm')}
                      className={`px-2 py-0.5 rounded ${previewPaper === '58mm' ? 'bg-indigo-600 text-white' : 'text-slate-400'}`}
                    >
                      58mm
                    </button>
                  </div>
                </div>

                {(() => {
                  const previewFontSizes = resolveReceiptFontSizes(storeSettings, selectedLoc, previewPaper);
                  return (
                <div
                  className={`mx-auto bg-white p-4 rounded-xl border border-slate-300 shadow-md font-mono text-slate-900 transition-all ${
                    previewPaper === '58mm' ? 'max-w-[280px]' : 'max-w-[340px]'
                  }`}
                  style={{ fontSize: `${previewFontSizes.basePx}px` }}
                >
                  <div className="text-center border-b border-dashed border-slate-400 pb-2.5 space-y-0.5">
                    {/* 1. Main Brand Name (Always Apex Title) */}
                    <div
                      className="font-black text-sm uppercase tracking-wide leading-tight mb-0.5 text-slate-900"
                      style={getOrgNameFontCssStyle(storeSettings, { includeSize: true })}
                    >
                      {storeSettings.businessName || 'ROYAL SILK MILLS'}
                    </div>

                    {/* 2. Branch Sub-Heading (Printed directly beneath Brand Name) */}
                    {(bSettings.branchDisplayName || selectedLoc.name) &&
                      (bSettings.branchDisplayName || selectedLoc.name).toLowerCase() !==
                        (storeSettings.businessName || '').toLowerCase() && (
                        <div
                          className="text-xs text-slate-700 italic leading-snug mb-0.5"
                          style={{
                            fontFamily: resolveFontFamilyCss(
                              bSettings.branchNameFont?.fontFamily ||
                                storeSettings.invoiceHeader?.branchNameFont?.fontFamily ||
                                'Outfit',
                              storeSettings.customReceiptFonts,
                              'sans-serif'
                            ),
                            letterSpacing: bSettings.branchNameFont?.letterSpacing || '0px',
                            textTransform: bSettings.branchNameFont?.textTransform || 'none',
                          }}
                        >
                          {bSettings.branchDisplayName || selectedLoc.name}
                        </div>
                    )}

                    <div className="text-[10px] text-slate-600 font-bold uppercase mt-1">
                      {bSettings.branchReceiptTitle || storeSettings.invoiceHeader?.invoiceTitle || 'TAX INVOICE'}
                    </div>
                    <div className="text-[10px] text-slate-600">{bSettings.branchAddress || storeSettings.address || selectedLoc.address}</div>
                    <div className="text-[10px] text-slate-600">
                      Ph: {bSettings.branchPhone || storeSettings.phone || selectedLoc.phone} | GST: {bSettings.branchTaxNumber || storeSettings.gstinTaxId || selectedLoc.taxNumber}
                    </div>
                  </div>

                  <div
                    className="py-2 border-b border-dashed border-slate-400 space-y-0.5"
                    style={{ fontSize: `${previewFontSizes.metaPx}px` }}
                  >
                    <div className="flex justify-between gap-2">
                      <span>Invoice #: {extractCleanBranchCode(selectedLoc)}261110001</span>
                      <span>{formatLiveReceiptDateTime(liveClockNow)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Customer: Sneha Patel</span>
                      <span>Cashier: Devika S.</span>
                    </div>
                  </div>

                  <div className="py-2 border-b border-dashed border-slate-400">
                    <table className="w-full" style={{ fontSize: `${previewFontSizes.tablePx}px` }}>
                      <thead>
                        <tr className="border-b border-slate-300 text-slate-700">
                          <th className="text-left py-0.5">Item</th>
                          <th className="text-right py-0.5">Qty</th>
                          <th className="text-right py-0.5">Rate</th>
                          <th className="text-right py-0.5">Net</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        <tr>
                          <td className="py-1">Mulberry Silk</td>
                          <td className="text-right">3.0m</td>
                          <td className="text-right">{currency} 48.00</td>
                          <td className="text-right font-bold">{currency} 144.00</td>
                        </tr>
                        <tr>
                          <td className="py-1">Brocade Jacquard</td>
                          <td className="text-right">2.0m</td>
                          <td className="text-right">{currency} 65.00</td>
                          <td className="text-right font-bold">{currency} 130.00</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div className="py-2 border-b border-dashed border-slate-400 text-[10px] space-y-1">
                    <div className="flex justify-between">
                      <span>Subtotal:</span>
                      <span>{currency} 274.00</span>
                    </div>
                    <div className="flex justify-between text-emerald-700 font-bold">
                      <span>Discount (10%):</span>
                      <span>- {currency} 27.40</span>
                    </div>
                    <div
                      className="flex justify-between font-black border-t border-slate-300 pt-1"
                      style={{ fontSize: `${previewFontSizes.totalsPx}px` }}
                    >
                      <span>GRAND TOTAL:</span>
                      <span>{currency} 246.60</span>
                    </div>
                  </div>

                  <div className="pt-2 text-center text-[10px] space-y-1 text-slate-600">
                    <div className="font-bold text-slate-800">
                      {bSettings.branchThankYouMessage || '*** THANK YOU FOR VISITING ***'}
                    </div>
                    <div className="text-[9px] italic border-t border-dotted border-slate-300 pt-1 text-slate-500">
                      {bSettings.branchReturnPolicyNote ||
                        'Exchanges accepted at ANY branch nationwide within 7 days with this bill.'}
                    </div>
                  </div>
                </div>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: CROSS-BRANCH EXCHANGE RULES */}
      {activeSubTab === 'cross_branch' && (
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-5 text-xs">
          <div>
            <h3 className="font-bold text-slate-900 text-sm uppercase tracking-wide flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-indigo-600" />
              <span>Cross-Branch Return & Inventory Exchange Policies</span>
            </h3>
            <p className="text-slate-500 text-xs">
              Configure how this branch processes customer returns and product exchanges for items originally purchased at other locations.
            </p>
          </div>

          <div className="space-y-3">
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-bold text-slate-900 text-xs sm:text-sm">
                  Allow Cross-Branch Returns & Exchanges at {selectedLoc?.name}
                </div>
                <p className="text-[11px] text-slate-500">
                  When enabled, customers can bring items purchased at any other company showroom or warehouse and return/exchange them here.
                </p>
              </div>

              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={bSettings.allowCrossBranchReturns !== false}
                  onChange={(e) => handleUpdateBranchSettings({ allowCrossBranchReturns: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
              </label>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-bold text-slate-900 text-xs sm:text-sm">
                  Auto-Restock Returned Goods to This Branch's Inventory
                </div>
                <p className="text-[11px] text-slate-500">
                  When an item from another branch is returned or exchanged at this branch, automatically replenish and increase this branch's local stock.
                </p>
              </div>

              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={bSettings.autoRestockReturnedGoods !== false}
                  onChange={(e) => handleUpdateBranchSettings({ autoRestockReturnedGoods: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
              </label>
            </div>
          </div>

          {/* Explanation Architecture Card */}
          <div className="p-4 bg-indigo-50 border border-indigo-200 rounded-xl space-y-2 text-indigo-950">
            <div className="font-bold text-xs flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-indigo-600" />
              <span>How Inter-Branch Accounting & Inventory Synchronization Works</span>
            </div>
            <div className="text-[11px] space-y-1.5 text-indigo-900">
              <div className="flex items-start gap-2">
                <span className="font-bold bg-indigo-200 text-indigo-900 rounded-full w-4 h-4 flex items-center justify-center shrink-0 text-[10px]">
                  1
                </span>
                <span>
                  <strong>Physical Inventory:</strong> Customer brings the item to this branch. The goods are physically placed on this branch's shelves, and local stock is credited (+Qty).
                </span>
              </div>
              <div className="flex items-start gap-2">
                <span className="font-bold bg-indigo-200 text-indigo-900 rounded-full w-4 h-4 flex items-center justify-center shrink-0 text-[10px]">
                  2
                </span>
                <span>
                  <strong>Financial Settlement:</strong> The original branch recognized the revenue and received the cash. This branch gave the refund or replacement item. The system generates an <strong>Inter-Branch Settlement Voucher</strong> debiting the origin branch and crediting this branch.
                </span>
              </div>
              <div className="flex items-start gap-2">
                <span className="font-bold bg-indigo-200 text-indigo-900 rounded-full w-4 h-4 flex items-center justify-center shrink-0 text-[10px]">
                  3
                </span>
                <span>
                  <strong>Audit Trail:</strong> Both the original receipt and the exchange voucher display linked cross-branch reference numbers. Accountants can review and clear balances in the <em>Inter-Branch Settlements Ledger</em>.
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: BRANCH DETAILS & STATE GST */}
      {activeSubTab === 'profile' && (
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4 text-xs">
          <div>
            <h3 className="font-bold text-slate-900 text-sm uppercase tracking-wide flex items-center gap-2">
              <Building2 className="w-4 h-4 text-indigo-600" />
              <span>Branch Commercial & Legal Identity</span>
            </h3>
            <p className="text-slate-500 text-xs">
              Configure branch name, manager in charge, state tax identification (GSTIN), and invoice prefix.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Location Official Name *</label>
              <input
                type="text"
                value={selectedLoc.name}
                onChange={(e) => updateLocation(selectedLoc.id, { name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-bold focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Branch Code (Identifier) *</label>
              <input
                type="text"
                value={selectedLoc.code}
                onChange={(e) => updateLocation(selectedLoc.id, { code: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Branch Manager In-Charge</label>
              <input
                type="text"
                value={selectedLoc.managerName || ''}
                onChange={(e) => updateLocation(selectedLoc.id, { managerName: e.target.value })}
                placeholder="e.g. Aarav Mehta"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Active Receipt &amp; CSV Short Code (Derived from Branch Code)</label>
              <div className="w-full px-3 py-2 border border-slate-200 bg-slate-50 rounded-lg font-mono uppercase text-slate-900 font-bold flex items-center justify-between">
                <span>{extractCleanBranchCode(selectedLoc)}</span>
                <span className="text-[11px] font-normal text-slate-500">
                  Sample: {extractCleanBranchCode(selectedLoc)}261110001
                </span>
              </div>
              <span className="text-[10px] text-slate-500 mt-1 block">
                Standard invoice format is <code>branchcodeyymmddxxx</code>. Automatically uses your configured <strong>Branch Code</strong> ({selectedLoc.code || extractCleanBranchCode(selectedLoc)}) across POS receipts and Bulk CSV headers.
              </span>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Contact Phone</label>
              <input
                type="text"
                value={selectedLoc.phone}
                onChange={(e) => updateLocation(selectedLoc.id, { phone: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Branch GSTIN / State Tax ID</label>
              <input
                type="text"
                value={selectedLoc.taxNumber}
                onChange={(e) => updateLocation(selectedLoc.id, { taxNumber: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="font-semibold text-slate-700 block mb-1">Physical Address</label>
              <input
                type="text"
                value={selectedLoc.address}
                onChange={(e) => updateLocation(selectedLoc.id, { address: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
