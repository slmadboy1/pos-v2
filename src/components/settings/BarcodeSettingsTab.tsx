import React, { useState, useMemo, useEffect } from 'react';
import {
  Barcode,
  Sliders,
  Printer,
  Sparkles,
  HelpCircle,
  Copy,
  Check,
  RotateCcw,
  Tag,
  ShieldCheck,
  Layers,
  Cpu,
  Eye,
  EyeOff,
  Code,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  X,
} from 'lucide-react';
import { StoreSettings, BarcodeCipherSettings, IndustrialBarcodeSettings, FabricItem } from '../../types';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  CIPHER_PRESET_DEFINITIONS,
  encodePriceToCipher,
  explainCipherEncoding,
  executePrintBarcodes,
  generateZplScript,
  generateTsplScript,
  BarcodePrintOptions,
} from '../../utils/printBarcodes';
import { useApp } from '../../context/AppContext';

interface BarcodeSettingsTabProps {
  formSettings: StoreSettings;
  setFormSettings: React.Dispatch<React.SetStateAction<StoreSettings>>;
  onSave: () => void;
  triggerSuccess: (msg: string) => void;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

const DEFAULT_CIPHER: BarcodeCipherSettings = {
  enabled: true,
  targetPrice: 'cost_price',
  presetWord: 'CUSTOM',
  digit0: '',
  digit1: '',
  digit2: '',
  digit3: '',
  digit4: '',
  digit5: '',
  digit6: '',
  digit7: '',
  digit8: '',
  digit9: '',
  repeatChar1: 'P',
  repeatChar2: 'J',
  repeatChar3: 'Z',
  repeatRule: 'consecutive_only',
  prefix: '',
  suffix: '',
  displayFormat: 'cipher_only',
  rounding: 'round_whole',
  includeDecimal: false,
  organizationNameInBarcode: '',
  barcodeLength: 8,
  barcodeStartingPoint: '10000000',
  enableOrganizationName: true,
  enableEmptyPriceLetter: true,
  enableSerialNumber: false,
  enablePriceCode: true,
  enableProductName: true,
  repeatHandling: true,
  loopPattern: 'loop_2nd_3rd',
  emptyLetter: 'S',
};

const DEFAULT_INDUSTRIAL: IndustrialBarcodeSettings = {
  labelPreset: 'tag_50x25',
  customWidthMm: 50,
  customHeightMm: 25,
  columnsCount: 1,
  horizontalGapMm: 2,
  verticalGapMm: 2,
  printerDpi: 203,
  darknessBurn: 10,
  printSpeedIps: 4,
  sensorType: 'gap_notch',
  printerProtocol: 'direct_thermal',
  symbology: 'code128',
  barcodeHeightMm: 12,
  barcodeLineWidth: 'medium',
  showHumanReadableText: true,
  humanTextPosition: 'below',
  defaultShowStoreName: true,
  defaultShowItemName: true,
  defaultShowItemCode: true,
  defaultShowCategory: true,
  defaultShowWidth: true,
  defaultShowColor: true,
  defaultShowRollBatch: true,
  defaultShowHsnCode: false,
  defaultShowRetailPrice: true,
  defaultShowPriceCipher: true,
  borderStyle: 'none',
};

export const BarcodeSettingsTab: React.FC<BarcodeSettingsTabProps> = ({
  formSettings,
  setFormSettings,
  onSave,
  triggerSuccess,
}) => {
  const { currentLocation, fabrics, updateStoreSettings } = useApp();

  // Active section inside the tab
  const [subSection, setSubSection] = useState<'profile' | 'cipher' | 'hardware' | 'geometry' | 'scripts'>('profile');

  // Accordion states for System Profile (Image 1)
  const [repeatAccordionOpen, setRepeatAccordionOpen] = useState(true);
  const [emptyAccordionOpen, setEmptyAccordionOpen] = useState(true);

  // Simulator state
  const [simPrice, setSimPrice] = useState<number>(5295);
  const [copiedScriptType, setCopiedScriptType] = useState<'zpl' | 'tspl' | null>(null);

  const cipher: BarcodeCipherSettings = useMemo(
    () => ({ ...DEFAULT_CIPHER, ...(formSettings.barcodeCipher || {}) }),
    [formSettings.barcodeCipher]
  );

  const industrial: IndustrialBarcodeSettings = useMemo(
    () => ({ ...DEFAULT_INDUSTRIAL, ...(formSettings.industrialBarcodeSettings || {}) }),
    [formSettings.industrialBarcodeSettings]
  );

  const currentCipherWord = useMemo(() => {
    return [
      cipher.digit1 || '',
      cipher.digit2 || '',
      cipher.digit3 || '',
      cipher.digit4 || '',
      cipher.digit5 || '',
      cipher.digit6 || '',
      cipher.digit7 || '',
      cipher.digit8 || '',
      cipher.digit9 || '',
      cipher.digit0 || '',
    ].join('');
  }, [
    cipher.digit1,
    cipher.digit2,
    cipher.digit3,
    cipher.digit4,
    cipher.digit5,
    cipher.digit6,
    cipher.digit7,
    cipher.digit8,
    cipher.digit9,
    cipher.digit0,
  ]);

  const [cipherKeywordInput, setCipherKeywordInput] = useState<string>(currentCipherWord);

  useEffect(() => {
    setCipherKeywordInput(currentCipherWord);
  }, [currentCipherWord]);

  // Real-time duplicate character validation for the keyword input
  const duplicateKeywordChars = useMemo(() => {
    const raw = cipherKeywordInput.trim().toUpperCase();
    const counts: Record<string, number> = {};
    const dups: string[] = [];
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === ' ') continue;
      counts[ch] = (counts[ch] || 0) + 1;
      if (counts[ch] === 2 && !dups.includes(ch)) {
        dups.push(ch);
      }
    }
    return dups;
  }, [cipherKeywordInput]);

  const handleCipherKeywordChange = (newVal: string) => {
    const clean = newVal.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    setCipherKeywordInput(clean);

    // Compute duplicates
    const counts: Record<string, number> = {};
    const dups: string[] = [];
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      counts[ch] = (counts[ch] || 0) + 1;
      if (counts[ch] === 2 && !dups.includes(ch)) {
        dups.push(ch);
      }
    }

    if (clean.length === 10 && dups.length === 0) {
      updateCipher({
        presetWord: clean,
        digit1: clean[0],
        digit2: clean[1],
        digit3: clean[2],
        digit4: clean[3],
        digit5: clean[4],
        digit6: clean[5],
        digit7: clean[6],
        digit8: clean[7],
        digit9: clean[8],
        digit0: clean[9],
      });
      triggerSuccess(`Secret cipher updated: "${clean}" (10 unique characters mapped)`);
    } else if (clean.length === 0) {
      updateCipher({
        presetWord: 'CUSTOM',
        digit1: '',
        digit2: '',
        digit3: '',
        digit4: '',
        digit5: '',
        digit6: '',
        digit7: '',
        digit8: '',
        digit9: '',
        digit0: '',
      });
    }
  };

  const updateCipher = (partial: Partial<BarcodeCipherSettings>) => {
    const nextCipher = {
      ...DEFAULT_CIPHER,
      ...(formSettings.barcodeCipher || {}),
      ...partial,
    };
    const next = {
      ...formSettings,
      barcodeCipher: nextCipher,
    };
    setFormSettings(next);
    updateStoreSettings(next);
  };

  const updateIndustrial = (partial: Partial<IndustrialBarcodeSettings>) => {
    const nextIndustrial = {
      ...DEFAULT_INDUSTRIAL,
      ...(formSettings.industrialBarcodeSettings || {}),
      ...partial,
    };
    const next = {
      ...formSettings,
      industrialBarcodeSettings: nextIndustrial,
    };
    setFormSettings(next);
    updateStoreSettings(next);
  };

  // Apply a 10-letter preset word
  const handleApplyPreset = (presetId: string) => {
    const found = CIPHER_PRESET_DEFINITIONS.find((p) => p.id === presetId);
    if (!found) return;

    updateCipher({
      presetWord: found.id,
      digit1: found.digits['1'],
      digit2: found.digits['2'],
      digit3: found.digits['3'],
      digit4: found.digits['4'],
      digit5: found.digits['5'],
      digit6: found.digits['6'],
      digit7: found.digits['7'],
      digit8: found.digits['8'],
      digit9: found.digits['9'],
      digit0: found.digits['0'],
    });
    triggerSuccess(`Applied '${found.name}' cipher keyword!`);
  };



  // Check digit collisions / uniqueness
  const digitLetters = [
    cipher.digit0,
    cipher.digit1,
    cipher.digit2,
    cipher.digit3,
    cipher.digit4,
    cipher.digit5,
    cipher.digit6,
    cipher.digit7,
    cipher.digit8,
    cipher.digit9,
  ].map((s) => (s || '').toUpperCase().trim());

  const duplicateDigits = useMemo(() => {
    const counts: Record<string, number> = {};
    digitLetters.forEach((l) => {
      if (l) counts[l] = (counts[l] || 0) + 1;
    });
    return Object.entries(counts)
      .filter(([_, count]) => count > 1)
      .map(([l]) => l);
  }, [digitLetters]);

  // Simulator explanation
  const simulation = useMemo(() => {
    return explainCipherEncoding(simPrice, cipher);
  }, [simPrice, cipher]);

  // Sample fabric for preview
  const sampleFabric: FabricItem = useMemo(() => {
    if (fabrics && fabrics.length > 0) {
      return fabrics[0];
    }
    return {
      id: 'sample-fabric-01',
      name: 'Pure Mulberry Silk Jacquard',
      code: 'SILK-8821',
      barcode: '890123456789',
      category: 'Pure Silk',
      color: 'Emerald Green',
      weave: 'Jacquard',
      widthInches: 44,
      unit: 'm',
      costPrice: 450,
      wholesalePrice: 650,
      retailPrice: 850,
      currentStock: 120,
      hsnCode: '5007',
      rollId: 'R-104',
      batchNumber: 'B-24',
      primarySupplierId: 'sup-1',
      locationId: currentLocation.id,
      reorderLevel: 20,
      isActive: true,
      lastUpdated: new Date().toISOString(),
    };
  }, [fabrics, currentLocation.id]);

  // Calibration test print handler
  const handleTestPrintCalibration = () => {
    const printOptions: BarcodePrintOptions = {
      preset: industrial.labelPreset,
      showPrice: industrial.defaultShowRetailPrice,
      showWidth: industrial.defaultShowWidth,
      showColor: industrial.defaultShowColor,
      showCategory: industrial.defaultShowCategory,
      showRollBatch: industrial.defaultShowRollBatch,
      showHsnCode: industrial.defaultShowHsnCode,
      showStoreName: industrial.defaultShowStoreName,
      showBarcodeNumber: industrial.showHumanReadableText,
      showPriceCipher: industrial.defaultShowPriceCipher && cipher.enabled,
      customWidthMm: industrial.customWidthMm,
      customHeightMm: industrial.customHeightMm,
      columnsCount: industrial.columnsCount,
      borderStyle: industrial.borderStyle,
    };

    executePrintBarcodes(
      [{ fabric: sampleFabric, quantity: 1 }],
      printOptions,
      formSettings,
      currentLocation
    );
    triggerSuccess('Calibration label sent to popup print spooler!');
  };

  const handleCopyScript = (type: 'zpl' | 'tspl') => {
    const printOptions: BarcodePrintOptions = {
      preset: industrial.labelPreset,
      showPrice: industrial.defaultShowRetailPrice,
      showWidth: industrial.defaultShowWidth,
      showColor: industrial.defaultShowColor,
      showCategory: industrial.defaultShowCategory,
      showRollBatch: industrial.defaultShowRollBatch,
      showHsnCode: industrial.defaultShowHsnCode,
      showStoreName: industrial.defaultShowStoreName,
      showBarcodeNumber: industrial.showHumanReadableText,
      showPriceCipher: industrial.defaultShowPriceCipher && cipher.enabled,
    };

    const code =
      type === 'zpl'
        ? generateZplScript([{ fabric: sampleFabric, quantity: 1 }], formSettings, printOptions)
        : generateTsplScript([{ fabric: sampleFabric, quantity: 1 }], formSettings, printOptions);

    navigator.clipboard.writeText(code);
    setCopiedScriptType(type);
    triggerSuccess(`Copied ${type.toUpperCase()} command script to clipboard!`);
    setTimeout(() => setCopiedScriptType(null), 2500);
  };

  return (
    <div className="space-y-4">
      {/* Top Banner & Mode Selector */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-amber-50 border border-amber-200 text-amber-700 rounded-lg">
              <Barcode className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 uppercase tracking-tight">
                  Industrial Barcode & Secret Price Cipher Settings
                </h2>
                <span className="text-[10px] bg-amber-100 text-amber-800 font-mono font-bold px-2 py-0.5 rounded">
                  Direct Thermal & Cost Encryption
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure 0–9 unique letter price ciphers, 1st–3rd repeat digit substitutions, label dimensions, and Zebra/TSC hardware thermal protocols.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              id="barcode-test-print-btn"
              type="button"
              onClick={handleTestPrintCalibration}
              className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors"
            >
              <Printer className="w-3.5 h-3.5 text-amber-400" />
              <span>Test Print Calibration Tag</span>
            </button>
          </div>
        </div>

        {/* Sub-tabs navigation */}
        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setSubSection('profile')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              subSection === 'profile'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>System Profile (Enterprise Standard)</span>
          </button>

          <button
            type="button"
            onClick={() => setSubSection('cipher')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              subSection === 'cipher'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Price Cipher & Cost Code (0-9 Letters)</span>
          </button>

          <button
            type="button"
            onClick={() => setSubSection('hardware')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              subSection === 'hardware'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>Printer Hardware & Thermal Burn</span>
          </button>

          <button
            type="button"
            onClick={() => setSubSection('geometry')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              subSection === 'geometry'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Label Geometry & Visibility Defaults</span>
          </button>

          <button
            type="button"
            onClick={() => setSubSection('scripts')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              subSection === 'scripts'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Code className="w-3.5 h-3.5" />
            <span>Raw Industrial Scripts (ZPL / TSPL)</span>
          </button>
        </div>
      </div>

      {/* SECTION 0: SYSTEM PROFILE (MATCHING IMAGE 1) */}
      {subSection === 'profile' && (
        <div className="space-y-4 animate-fadeIn">
          {/* Main Profile Card */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-600" />
                  <span>Barcode Configuration &amp; System Profile</span>
                  <span className="text-[10px] font-mono bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded font-bold">
                    Profile: {cipher.organizationNameInBarcode || formSettings.businessName || "Store"}
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Direct mapping of organizational barcode generator, length, starting sequence, visual toggles, and cipher definitions.
                </p>
              </div>

              <div className="flex flex-col sm:items-end gap-1">
                <div className="flex items-center gap-2">
                  <label htmlFor="custom-cipher-keyword-input" className="text-xs font-bold text-slate-700 whitespace-nowrap flex items-center gap-1">
                    <Code className="w-3.5 h-3.5 text-amber-600" />
                    <span>Secret Cipher Text:</span>
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="custom-cipher-keyword-input"
                      type="text"
                      maxLength={10}
                      value={cipherKeywordInput}
                      onChange={(e) => handleCipherKeywordChange(e.target.value)}
                      placeholder="ENTER 10 LETTERS"
                      className={`px-3 py-1.5 bg-white border rounded-lg font-mono font-bold text-xs uppercase tracking-wider w-44 transition-all focus:outline-hidden ${
                        duplicateKeywordChars.length > 0
                          ? 'border-rose-500 text-rose-700 bg-rose-50/50 ring-2 ring-rose-200'
                          : cipherKeywordInput.length === 10
                          ? 'border-emerald-500 text-emerald-800 bg-emerald-50/30 ring-2 ring-emerald-200'
                          : 'border-slate-300 text-slate-900 focus:ring-2 focus:ring-amber-500'
                      }`}
                    />
                    {cipherKeywordInput && (
                      <button
                        type="button"
                        onClick={() => handleCipherKeywordChange('')}
                        className="absolute right-2 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
                        title="Clear Cipher Text"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
                      cipherKeywordInput.length === 10 && duplicateKeywordChars.length === 0
                        ? 'bg-emerald-100 text-emerald-800'
                        : duplicateKeywordChars.length > 0
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {cipherKeywordInput.length}/10
                  </span>
                </div>

                {/* Duplicate character warning message */}
                {duplicateKeywordChars.length > 0 && (
                  <div className="text-rose-600 text-[11px] font-semibold flex items-center gap-1 animate-fadeIn">
                    <AlertTriangle className="w-3 h-3 text-rose-500 shrink-0" />
                    <span>
                      Duplicate character <strong className="font-mono bg-rose-100 px-1 rounded text-rose-900">"{duplicateKeywordChars.join(', ')}"</strong> detected! Characters must not repeat.
                    </span>
                  </div>
                )}

                {cipherKeywordInput.length > 0 && cipherKeywordInput.length < 10 && duplicateKeywordChars.length === 0 && (
                  <span className="text-[10px] text-amber-700 font-medium">
                    Type {10 - cipherKeywordInput.length} more unique character{10 - cipherKeywordInput.length === 1 ? '' : 's'} to map digits 1-9 &amp; 0.
                  </span>
                )}

                {cipherKeywordInput.length === 10 && duplicateKeywordChars.length === 0 && (
                  <span className="text-[10px] text-emerald-700 font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    <span>Mapped: 1={cipherKeywordInput[0]}, 2={cipherKeywordInput[1]}, ..., 0={cipherKeywordInput[9]}</span>
                  </span>
                )}
              </div>
            </div>

            {/* Field 1: Organization Name In Barcode */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-800">
                Organization Name In Barcode
              </label>
              <input
                type="text"
                value={cipher.organizationNameInBarcode ?? ''}
                onChange={(e) => updateCipher({ organizationNameInBarcode: e.target.value })}
                placeholder={formSettings.businessName ? `e.g. ${formSettings.businessName}` : "Enter organization name"}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
              />
              <p className="text-[11px] text-slate-500">
                Inherits from Company Profile (<strong>{formSettings.businessName || 'Store'}</strong>) if left blank. Custom organization name will appear on printed barcode tags.
              </p>
            </div>

            {/* Row: Barcode Length & Barcode Starting Point */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  Barcode Length
                </label>
                <input
                  type="number"
                  min="4"
                  max="18"
                  value={cipher.barcodeLength || 8}
                  onChange={(e) => updateCipher({ barcodeLength: parseInt(e.target.value) || 8 })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  Barcode Starting Point
                </label>
                <input
                  type="text"
                  value={cipher.barcodeStartingPoint || '10000000'}
                  onChange={(e) => updateCipher({ barcodeStartingPoint: e.target.value })}
                  placeholder="e.g. 10000000"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono font-bold text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </div>

            {/* 6 Toggle Switches (Matching Image 1) */}
            <div className="pt-2 border-t border-slate-100">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {/* 1. Enable Organization Name */}
                <label className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-200 hover:bg-slate-100 transition-colors cursor-pointer">
                  <span className="text-xs font-bold text-slate-800">Enable Organization Name</span>
                  <input
                    type="checkbox"
                    checked={cipher.enableOrganizationName !== false}
                    onChange={(e) => updateCipher({ enableOrganizationName: e.target.checked })}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300"
                  />
                </label>

                {/* 2. Enable Empty Price Letter */}
                <label className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-200 hover:bg-slate-100 transition-colors cursor-pointer">
                  <span className="text-xs font-bold text-slate-800">Enable Empty Price Letter</span>
                  <input
                    type="checkbox"
                    checked={cipher.enableEmptyPriceLetter !== false}
                    onChange={(e) => updateCipher({ enableEmptyPriceLetter: e.target.checked })}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300"
                  />
                </label>

                {/* 3. Enable Serial Number */}
                <label className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-200 hover:bg-slate-100 transition-colors cursor-pointer">
                  <span className="text-xs font-bold text-slate-800">Enable Serial Number</span>
                  <input
                    type="checkbox"
                    checked={cipher.enableSerialNumber === true}
                    onChange={(e) => updateCipher({ enableSerialNumber: e.target.checked })}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300"
                  />
                </label>

                {/* 4. Enable Price Code */}
                <label className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-200 hover:bg-slate-100 transition-colors cursor-pointer">
                  <span className="text-xs font-bold text-slate-800">Enable Price Code</span>
                  <input
                    type="checkbox"
                    checked={cipher.enablePriceCode !== false}
                    onChange={(e) => updateCipher({ enablePriceCode: e.target.checked })}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300"
                  />
                </label>

                {/* 5. Enable Product Name */}
                <label className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-200 hover:bg-slate-100 transition-colors cursor-pointer">
                  <span className="text-xs font-bold text-slate-800">Enable Product Name</span>
                  <input
                    type="checkbox"
                    checked={cipher.enableProductName !== false}
                    onChange={(e) => updateCipher({ enableProductName: e.target.checked })}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300"
                  />
                </label>

                {/* 6. Repeat Handling */}
                <label className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-200 hover:bg-slate-100 transition-colors cursor-pointer">
                  <span className="text-xs font-bold text-slate-800">Repeat Handling</span>
                  <input
                    type="checkbox"
                    checked={cipher.repeatHandling !== false}
                    onChange={(e) => updateCipher({ repeatHandling: e.target.checked })}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300"
                  />
                </label>
              </div>
            </div>

            {/* Digit Mapping Grid 0 to 9 (Matching Image 1) */}
            <div className="pt-2 border-t border-slate-100">
              <div className="mb-2.5">
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Base Digit Cipher Mapping (0 - 9)
                </h4>
                <p className="text-[11px] text-slate-500">
                  Assign a unique substitution letter for each decimal digit. Required for price code encryption.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {[
                  { digit: '0', key: 'digit0' },
                  { digit: '1', key: 'digit1' },
                  { digit: '2', key: 'digit2' },
                  { digit: '3', key: 'digit3' },
                  { digit: '4', key: 'digit4' },
                  { digit: '5', key: 'digit5' },
                  { digit: '6', key: 'digit6' },
                  { digit: '7', key: 'digit7' },
                  { digit: '8', key: 'digit8' },
                  { digit: '9', key: 'digit9' },
                ].map(({ digit, key }) => {
                  const val = ((cipher as any)[key] || '').toUpperCase().trim();
                  const isDup = duplicateDigits.includes(val) && val !== '';
                  return (
                    <div
                      key={digit}
                      className={`p-2.5 rounded-lg border space-y-1 transition-all ${
                        isDup
                          ? 'bg-rose-50 border-rose-300 ring-1 ring-rose-200'
                          : val
                          ? 'bg-slate-50 border-slate-200'
                          : 'bg-amber-50/40 border-amber-200'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <label className="block text-[11px] font-bold text-slate-700">
                          Code for {digit}<span className="text-rose-600">*</span>
                        </label>
                        {isDup && (
                          <span className="text-[9px] font-bold text-rose-600 bg-rose-100 px-1 rounded">
                            Duplicate!
                          </span>
                        )}
                      </div>
                      <select
                        value={val}
                        onChange={(e) => updateCipher({ [key]: e.target.value })}
                        className={`w-full px-2 py-1.5 bg-white border rounded font-bold font-mono text-xs text-slate-900 focus:ring-2 focus:ring-amber-500 focus:border-amber-500 ${
                          isDup ? 'border-rose-400 text-rose-700' : 'border-slate-300'
                        }`}
                      >
                        <option value="">-- None --</option>
                        {ALPHABET.map((char) => (
                          <option key={char} value={char}>
                            {char}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Collapsible Accordion: Price Code Repeat Handling (Matching Image 1) */}
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <button
                type="button"
                onClick={() => setRepeatAccordionOpen(!repeatAccordionOpen)}
                className="w-full px-4 py-3 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-bold text-slate-800 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-slate-500" />
                  <span>Price Code Repeat Handling</span>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${
                    repeatAccordionOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {repeatAccordionOpen && (
                <div className="p-4 bg-white border-t border-slate-200 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Letter for 2nd Repeating Digit */}
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-800">
                        Letter for 2nd Repeating Digit (e.g., 55)<span className="text-rose-600">*</span>
                      </label>
                      <select
                        value={cipher.repeatChar1 || 'P'}
                        onChange={(e) => updateCipher({ repeatChar1: e.target.value })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500"
                      >
                        {ALPHABET.map((char) => (
                          <option key={char} value={char}>
                            {char}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Letter for 3rd Repeating Digit */}
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-800">
                        Letter for 3rd Repeating Digit (e.g., 555)<span className="text-rose-600">*</span>
                      </label>
                      <select
                        value={cipher.repeatChar2 || 'J'}
                        onChange={(e) => updateCipher({ repeatChar2: e.target.value })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500"
                      >
                        {ALPHABET.map((char) => (
                          <option key={char} value={char}>
                            {char}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Looping Pattern for Further Repeats */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-800">
                      Looping Pattern for Further Repeats (e.g., 5555)
                    </label>
                    <select
                      value={cipher.loopPattern || 'loop_2nd_3rd'}
                      onChange={(e) => updateCipher({ loopPattern: e.target.value as any })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500"
                    >
                      <option value="loop_2nd_3rd">
                        Alternate 2nd &amp; 3rd Repeat Letters (P, J, P, J...)
                      </option>
                      <option value="hold_3rd">
                        Hold 3rd Repeat Letter (P, J, J, J...)
                      </option>
                      <option value="empty_letter">
                        Use Empty Digit Letter ({cipher.emptyLetter || 'S'})
                      </option>
                      <option value="base_digit">
                        Revert to Base Digit Letter
                      </option>
                    </select>
                    <p className="text-[11px] text-slate-500">
                      Used in 4th, 5th, etc. repeat positions
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Collapsible Accordion: Price Code Empty Place Letter (Matching Image 1) */}
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <button
                type="button"
                onClick={() => setEmptyAccordionOpen(!emptyAccordionOpen)}
                className="w-full px-4 py-3 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-bold text-slate-800 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <Tag className="w-4 h-4 text-slate-500" />
                  <span>Price Code Empty Place Letter</span>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${
                    emptyAccordionOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {emptyAccordionOpen && (
                <div className="p-4 bg-white border-t border-slate-200 space-y-2">
                  <div className="max-w-xs space-y-1.5">
                    <label className="block text-xs font-bold text-slate-800">
                      Letter for Empty Digit<span className="text-rose-600">*</span>
                    </label>
                    <select
                      value={cipher.emptyLetter || 'S'}
                      onChange={(e) => updateCipher({ emptyLetter: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500"
                    >
                      {ALPHABET.map((char) => (
                        <option key={char} value={char}>
                          {char}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Substitutes null or zero-padded empty digit positions in price fields.
                  </p>
                </div>
              )}
            </div>

            {/* Interactive Live Verification & Simulator Box */}
            <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                  <Eye className="w-4 h-4 text-amber-700" />
                  <span>Live System Cipher Simulator &amp; Test</span>
                </span>
                <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                  Active Formula
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-700">Test Retail Price:</span>
                  <input
                    type="number"
                    value={simPrice}
                    onChange={(e) => setSimPrice(parseFloat(e.target.value) || 0)}
                    className="w-24 px-2 py-1 bg-white border border-amber-300 rounded font-bold text-xs text-slate-900"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-600">Calculated Cipher:</span>
                  <span className="font-mono font-black text-sm bg-slate-900 text-amber-300 px-2.5 py-1 rounded shadow-xs tracking-wider">
                    {encodePriceToCipher(simPrice, cipher)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 1: PRICE CIPHER & COST CODE */}
      {subSection === 'cipher' && (
        <div className="space-y-4 animate-fadeIn">
          {/* Main Cipher Card */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span>Secret Cost Price Cipher Engine</span>
                  <span className="text-[10px] font-mono bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded">
                    Garment & Textile Trade Standard
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Converts the purchase cost price or min floor rate into an encrypted letter sequence on the barcode label so sales staff know the bottom margin while customers only see a code.
                </p>
              </div>

              {/* Master Toggle */}
              <label className="flex items-center gap-2 cursor-pointer bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 transition-colors">
                <input
                  type="checkbox"
                  checked={cipher.enabled}
                  onChange={(e) => updateCipher({ enabled: e.target.checked })}
                  className="rounded border-slate-300 text-amber-600 focus:ring-amber-500 w-4 h-4"
                />
                <span className="text-xs font-bold text-slate-700">
                  {cipher.enabled ? 'Cipher Enabled' : 'Cipher Disabled'}
                </span>
              </label>
            </div>

            {duplicateDigits.length > 0 && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-2 text-xs text-rose-800">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  <strong>Duplicate letter detected:</strong> The letter(s) <strong>{duplicateDigits.join(', ')}</strong> are assigned to more than one digit. Each digit (0-9) must have a unique letter for unambiguous decoding.
                </span>
              </div>
            )}

            {/* Target Price & Formatting Options */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Target Price to Encrypt
                </label>
                <select
                  value={cipher.targetPrice}
                  onChange={(e) => updateCipher({ targetPrice: e.target.value as any })}
                  className="w-full text-xs font-semibold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-amber-500"
                >
                  <option value="cost_price">Fabric Cost Price (Purchase Rate)</option>
                  <option value="wholesale_price">Wholesale / Floor Price (Min Rate)</option>
                  <option value="retail_price">Retail MRP (Selling Rate)</option>
                </select>
                <span className="text-[10px] text-slate-500 mt-1 block">
                  Most textile merchants encode Cost Price (CP) to verify negotiation room.
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Display Badge Format
                </label>
                <select
                  value={cipher.displayFormat}
                  onChange={(e) => updateCipher({ displayFormat: e.target.value as any })}
                  className="w-full text-xs font-semibold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-amber-500"
                >
                  <option value="cipher_only">Pure Code Only (e.g. KHX - Default)</option>
                  <option value="secret_tag">* [CIPHER] * (e.g. *KHX*)</option>
                  <option value="cp_label">CP: [CIPHER] (e.g. CP: KHX)</option>
                  <option value="code_label">Code Only (e.g. KHX)</option>
                </select>
                <span className="text-[10px] text-slate-500 mt-1 block">
                  How the cipher is printed on the physical tag.
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Rounding & Decimals
                </label>
                <div className="space-y-1.5 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700">
                    <input
                      type="radio"
                      name="cipherRounding"
                      checked={cipher.rounding === 'round_whole' && !cipher.includeDecimal}
                      onChange={() => updateCipher({ rounding: 'round_whole', includeDecimal: false })}
                      className="text-amber-600 focus:ring-amber-500"
                    />
                    <span>Round to whole integer (e.g. 450.00 → 450)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700">
                    <input
                      type="radio"
                      name="cipherRounding"
                      checked={cipher.includeDecimal}
                      onChange={() => updateCipher({ rounding: 'exact', includeDecimal: true })}
                      className="text-amber-600 focus:ring-amber-500"
                    />
                    <span>Include exact cents/decimals (e.g. 450.50)</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Custom Keyword Input with Real-time Duplicate Detection */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
                    <Code className="w-3.5 h-3.5 text-amber-600" />
                    <span>Secret 10-Character Cipher Input</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Type your custom 10-character secret word. Each character directly encodes digits 1 to 9 and 0.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
                      cipherKeywordInput.length === 10 && duplicateKeywordChars.length === 0
                        ? 'bg-emerald-100 text-emerald-800'
                        : duplicateKeywordChars.length > 0
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {cipherKeywordInput.length} / 10 Characters
                  </span>
                  {cipherKeywordInput && (
                    <button
                      type="button"
                      onClick={() => handleCipherKeywordChange('')}
                      className="text-xs text-rose-600 hover:text-rose-700 font-semibold px-2 py-0.5 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 transition-colors cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                <input
                  type="text"
                  maxLength={10}
                  placeholder="e.g. MONEYTALKS, BLACKSMITH..."
                  value={cipherKeywordInput}
                  onChange={(e) => handleCipherKeywordChange(e.target.value)}
                  className={`font-mono uppercase font-bold text-xs px-3 py-2 bg-white border rounded-lg flex-1 transition-all focus:outline-hidden ${
                    duplicateKeywordChars.length > 0
                      ? 'border-rose-500 text-rose-800 bg-rose-50/50 ring-2 ring-rose-200'
                      : cipherKeywordInput.length === 10
                      ? 'border-emerald-500 text-emerald-800 bg-emerald-50/30 ring-2 ring-emerald-200'
                      : 'border-slate-300 text-slate-900 focus:ring-2 focus:ring-amber-500'
                  }`}
                />
              </div>

              {/* Duplicate character warning alert */}
              {duplicateKeywordChars.length > 0 && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-2 text-xs text-rose-800 animate-fadeIn">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>
                    <strong>Duplicate character detected:</strong> The character(s) <strong className="font-mono bg-rose-100 px-1 rounded text-rose-900">"{duplicateKeywordChars.join(', ')}"</strong> appear more than once! Every character in the 10-digit cipher must be distinct.
                  </span>
                </div>
              )}

              {cipherKeywordInput.length > 0 && cipherKeywordInput.length < 10 && duplicateKeywordChars.length === 0 && (
                <div className="text-[11px] text-amber-700 font-medium">
                  Please type {10 - cipherKeywordInput.length} more unique character(s) to complete the 10-digit key.
                </div>
              )}

              {cipherKeywordInput.length === 10 && duplicateKeywordChars.length === 0 && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    <strong>Valid 10-Character Cipher Key:</strong> 1={cipherKeywordInput[0]}, 2={cipherKeywordInput[1]}, 3={cipherKeywordInput[2]}, 4={cipherKeywordInput[3]}, 5={cipherKeywordInput[4]}, 6={cipherKeywordInput[5]}, 7={cipherKeywordInput[6]}, 8={cipherKeywordInput[7]}, 9={cipherKeywordInput[8]}, 0={cipherKeywordInput[9]}
                  </span>
                </div>
              )}

              {/* Optional Quick Presets */}
              <div className="pt-2 border-t border-slate-200/60">
                <span className="text-[11px] font-bold text-slate-600 block mb-1.5">
                  Or pick from optional merchant presets:
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
                  {CIPHER_PRESET_DEFINITIONS.map((preset) => {
                    const isSelected = cipherKeywordInput === preset.word;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleCipherKeywordChange(preset.word)}
                        className={`p-1.5 rounded-lg border text-center transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-amber-100 border-amber-500 font-black text-amber-900 ring-1 ring-amber-400'
                            : 'bg-white border-slate-200 hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        <span className="font-mono text-xs">{preset.word}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Digits 0 through 9 Unique Letters Grid */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-amber-600" />
                  <span>Unique Letter Mappings for Digits 0 through 9</span>
                </span>
                <span className="text-[10px] text-slate-500">
                  Must be 10 unique non-repeating letters
                </span>
              </div>

              <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
                {[
                  { label: 'Digit 0', key: 'digit0', val: cipher.digit0 },
                  { label: 'Digit 1', key: 'digit1', val: cipher.digit1 },
                  { label: 'Digit 2', key: 'digit2', val: cipher.digit2 },
                  { label: 'Digit 3', key: 'digit3', val: cipher.digit3 },
                  { label: 'Digit 4', key: 'digit4', val: cipher.digit4 },
                  { label: 'Digit 5', key: 'digit5', val: cipher.digit5 },
                  { label: 'Digit 6', key: 'digit6', val: cipher.digit6 },
                  { label: 'Digit 7', key: 'digit7', val: cipher.digit7 },
                  { label: 'Digit 8', key: 'digit8', val: cipher.digit8 },
                  { label: 'Digit 9', key: 'digit9', val: cipher.digit9 },
                ].map((item) => {
                  const upper = (item.val || '').toUpperCase().trim();
                  const isDup = duplicateDigits.includes(upper);
                  return (
                    <div
                      key={item.key}
                      className={`p-2 rounded-lg border text-center ${
                        isDup ? 'bg-rose-50 border-rose-300' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="text-[10px] font-bold text-slate-500">{item.label}</div>
                      <input
                        type="text"
                        maxLength={1}
                        value={item.val}
                        onChange={(e) => {
                          const char = e.target.value.toUpperCase().replace(/[^A-Z]/g, '');
                          updateCipher({ [item.key]: char } as any);
                        }}
                        className={`w-full text-center font-mono font-bold text-sm py-1 mt-1 bg-white border rounded focus:ring-1 ${
                          isDup
                            ? 'border-rose-400 text-rose-700 focus:ring-rose-500'
                            : 'border-slate-300 text-slate-900 focus:ring-amber-500'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Unique Letters for Repeating Digits (First to Third Repeats) */}
            <div className="p-3 bg-amber-50/50 border border-amber-200/80 rounded-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/60 pb-2">
                <div className="flex items-center gap-2">
                  <div className="p-1 bg-amber-600 text-white rounded">
                    <RotateCcw className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">
                      Repeating Digits Substitution Letters (1st to 3rd Duplicate)
                    </h4>
                    <p className="text-[10px] text-slate-600">
                      When prices contain repeated digits (e.g., 500, 1000, 444), unique substitute letters are used to disguise repeated patterns.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-slate-700">Rule:</span>
                  <select
                    value={cipher.repeatRule}
                    onChange={(e) => updateCipher({ repeatRule: e.target.value as any })}
                    className="text-xs font-semibold px-2 py-1 bg-white border border-amber-300 rounded-lg"
                  >
                    <option value="consecutive_only">Consecutive identical digits only (e.g. 500 → KHX)</option>
                    <option value="all_repeats">All repeated digits in price (e.g. 505 → KHX)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-white p-2.5 rounded-lg border border-amber-200">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">1st Duplicate Repeat</span>
                    <span className="text-[10px] bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded font-mono">
                      e.g. 0 in 500
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    <input
                      type="text"
                      maxLength={1}
                      value={cipher.repeatChar1}
                      onChange={(e) => {
                        const char = e.target.value.toUpperCase().replace(/[^A-Z]/g, '');
                        updateCipher({ repeatChar1: char });
                      }}
                      className="w-12 text-center font-mono font-bold text-base py-1 bg-amber-50/50 border border-amber-300 rounded focus:ring-1 focus:ring-amber-500"
                    />
                    <div className="text-[11px] text-slate-500 leading-tight">
                      First repeat replaces with <strong>'{cipher.repeatChar1 || 'X'}'</strong>.
                    </div>
                  </div>
                </div>

                <div className="bg-white p-2.5 rounded-lg border border-amber-200">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">2nd Duplicate Repeat</span>
                    <span className="text-[10px] bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded font-mono">
                      e.g. 0 in 1000
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    <input
                      type="text"
                      maxLength={1}
                      value={cipher.repeatChar2}
                      onChange={(e) => {
                        const char = e.target.value.toUpperCase().replace(/[^A-Z]/g, '');
                        updateCipher({ repeatChar2: char });
                      }}
                      className="w-12 text-center font-mono font-bold text-base py-1 bg-amber-50/50 border border-amber-300 rounded focus:ring-1 focus:ring-amber-500"
                    />
                    <div className="text-[11px] text-slate-500 leading-tight">
                      Second repeat replaces with <strong>'{cipher.repeatChar2 || 'Y'}'</strong>.
                    </div>
                  </div>
                </div>

                <div className="bg-white p-2.5 rounded-lg border border-amber-200">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">3rd Duplicate Repeat</span>
                    <span className="text-[10px] bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded font-mono">
                      e.g. 4 in 4444
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    <input
                      type="text"
                      maxLength={1}
                      value={cipher.repeatChar3}
                      onChange={(e) => {
                        const char = e.target.value.toUpperCase().replace(/[^A-Z]/g, '');
                        updateCipher({ repeatChar3: char });
                      }}
                      className="w-12 text-center font-mono font-bold text-base py-1 bg-amber-50/50 border border-amber-300 rounded focus:ring-1 focus:ring-amber-500"
                    />
                    <div className="text-[11px] text-slate-500 leading-tight">
                      Third repeat replaces with <strong>'{cipher.repeatChar3 || 'Z'}'</strong>.
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Interactive Real-Time Simulator & Breakdown */}
            <div className="bg-slate-900 text-white p-4 rounded-xl space-y-3 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                    Interactive Price Cipher Simulator & Rule Verifier
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                  <span>Quick Test:</span>
                  {[240, 500, 1000, 444, 1250, 25000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setSimPrice(amt)}
                      className="px-1.5 py-0.5 bg-slate-800 hover:bg-slate-700 rounded text-slate-300 font-mono transition-colors"
                    >
                      {getCurrencySymbol(formSettings)}{amt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                {/* Simulator Inputs */}
                <div className="space-y-2">
                  <label className="block text-[11px] font-semibold text-slate-300">
                    Enter any numeric price to test encoding:
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-400 font-mono">{getCurrencySymbol(formSettings)}</span>
                    <input
                      type="number"
                      value={simPrice}
                      onChange={(e) => setSimPrice(parseFloat(e.target.value) || 0)}
                      className="w-40 font-mono font-bold text-base px-3 py-1.5 bg-slate-800 border border-slate-700 text-white rounded-lg focus:ring-1 focus:ring-amber-400"
                    />
                    <span className="text-xs text-slate-400">
                      ({cipher.targetPrice.replace('_', ' ')})
                    </span>
                  </div>
                </div>

                {/* Simulated Badge Output */}
                <div className="bg-slate-800/80 p-3 rounded-lg border border-slate-700 flex flex-col justify-center items-start">
                  <span className="text-[10px] uppercase font-bold text-slate-400">
                    Simulated Printed Output on Tag:
                  </span>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="px-3 py-1 bg-amber-400 text-slate-950 font-mono font-extrabold text-sm rounded shadow-xs tracking-wider">
                      {simulation.finalCipher || '(empty)'}
                    </span>
                    <span className="text-xs text-slate-400 font-mono">
                      ← Output for {getCurrencySymbol(formSettings)}{simPrice}
                    </span>
                  </div>
                </div>
              </div>

              {/* Step-by-Step Transformation Table */}
              <div className="pt-2 border-t border-slate-800">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                  Step-by-Step Digit Encoding Logic:
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
                  {simulation.steps.map((step, idx) => (
                    <div
                      key={idx}
                      className="p-2 bg-slate-800 rounded border border-slate-700 text-xs font-mono flex flex-col justify-between"
                    >
                      <div className="flex items-center justify-between text-slate-400 text-[10px]">
                        <span>Pos {idx + 1}</span>
                        <span
                          className={`px-1 rounded text-[9px] ${
                            step.rule === 'direct_map'
                              ? 'bg-indigo-950 text-indigo-300'
                              : 'bg-amber-950 text-amber-300 font-bold'
                          }`}
                        >
                          {step.rule}
                        </span>
                      </div>
                      <div className="my-1 text-center font-bold text-sm">
                        <span className="text-slate-400">{step.digit}</span>
                        <span className="text-amber-400 mx-1">→</span>
                        <span className="text-white bg-slate-900 px-1.5 py-0.5 rounded border border-slate-600">
                          {step.outputChar}
                        </span>
                      </div>
                      <div className="text-[9px] text-slate-400 truncate" title={step.note}>
                        {step.note}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: PRINTER HARDWARE & THERMAL BURN */}
      {subSection === 'hardware' && (
        <div className="space-y-4 animate-fadeIn">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <span>Thermal Printer Hardware & Controller Calibration</span>
                <span className="text-[10px] font-mono bg-indigo-50 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded">
                  Zebra, TSC, Citizen, Godex
                </span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Calibrate DPI density, thermal head burn darkness, print speed, and transmission sensors for sharp, scannable barcode lines that never jam or fade.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Printer Protocol */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Printer Controller Protocol
                </label>
                <select
                  value={industrial.printerProtocol}
                  onChange={(e) => updateIndustrial({ printerProtocol: e.target.value as any })}
                  className="w-full text-xs font-semibold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-amber-500"
                >
                  <option value="direct_thermal">Direct Thermal (Heat-sensitive paper rolls)</option>
                  <option value="thermal_transfer">Thermal Transfer (Ribbon based / Polyester)</option>
                  <option value="generic_graphics">Universal Graphics Spooler (Any OS Driver)</option>
                  <option value="zpl">Zebra Programming Language (ZPL II)</option>
                  <option value="tspl">TSC Protocol (TSPL / TSPL2)</option>
                </select>
                <span className="text-[10px] text-slate-500 mt-1 block">
                  Direct Thermal is standard for quick fabric roll tags.
                </span>
              </div>

              {/* Printer DPI */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Printhead Resolution (DPI)
                </label>
                <select
                  value={industrial.printerDpi}
                  onChange={(e) => updateIndustrial({ printerDpi: parseInt(e.target.value) as any })}
                  className="w-full text-xs font-semibold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-amber-500"
                >
                  <option value={203}>203 DPI (8 dots/mm - Standard Zebra ZD220 / TSC TE244)</option>
                  <option value={300}>300 DPI (12 dots/mm - High Precision Crisp Barcodes)</option>
                  <option value={600}>600 DPI (24 dots/mm - Ultra-fine Micro Jewelry / Silk tags)</option>
                </select>
                <span className="text-[10px] text-slate-500 mt-1 block">
                  203 DPI matches 90% of industrial warehouse printers.
                </span>
              </div>

              {/* Sensor Type */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Media Sensor Type
                </label>
                <select
                  value={industrial.sensorType}
                  onChange={(e) => updateIndustrial({ sensorType: e.target.value as any })}
                  className="w-full text-xs font-semibold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-amber-500"
                >
                  <option value="gap_notch">Transmissive (Gap / Notch between labels)</option>
                  <option value="black_mark">Reflective (Black bar mark on back)</option>
                  <option value="continuous">Continuous Receipt / Fabric Roll (No gaps)</option>
                </select>
                <span className="text-[10px] text-slate-500 mt-1 block">
                  Ensures printer automatically stops at label borders without skipping.
                </span>
              </div>
            </div>

            {/* Darkness Burn Slider */}
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-800">
                    Thermal Head Burn Temperature / Darkness: {industrial.darknessBurn} / 15
                  </span>
                  <p className="text-[10px] text-slate-500">
                    Controls heat intensity on thermal paper. Higher values produce pitch-black barcodes.
                  </p>
                </div>
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-800">
                  {industrial.darknessBurn < 6
                    ? 'Light (Draft)'
                    : industrial.darknessBurn <= 11
                    ? 'Optimal (High Contrast)'
                    : 'Maximum Burn (Dark)'}
                </span>
              </div>

              <input
                type="range"
                min={1}
                max={15}
                step={1}
                value={industrial.darknessBurn}
                onChange={(e) => updateIndustrial({ darknessBurn: parseInt(e.target.value) })}
                className="w-full accent-amber-600 cursor-pointer"
              />

              <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                <span>1 (Fast Draft)</span>
                <span>8 (Factory Default)</span>
                <span>10 (Recommended Textile)</span>
                <span>15 (Maximum Burn)</span>
              </div>
            </div>

            {/* Print Speed & Symbology */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Print Speed
                </label>
                <select
                  value={industrial.printSpeedIps}
                  onChange={(e) => updateIndustrial({ printSpeedIps: parseInt(e.target.value) as any })}
                  className="w-full text-xs font-semibold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-amber-500"
                >
                  <option value={2}>2.0 Inches/sec (Ultra Crisp / Barcode Scannability)</option>
                  <option value={3}>3.0 Inches/sec (Balanced)</option>
                  <option value={4}>4.0 Inches/sec (Standard Industrial)</option>
                  <option value={5}>5.0 Inches/sec (High Velocity Batch)</option>
                  <option value={6}>6.0 Inches/sec (Max Speed)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Primary Barcode Symbology
                </label>
                <select
                  value={industrial.symbology}
                  onChange={(e) => updateIndustrial({ symbology: e.target.value as any })}
                  className="w-full text-xs font-semibold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-amber-500"
                >
                  <option value="code128">Code 128 (Universal High Density Alphanumeric)</option>
                  <option value="ean13">EAN-13 (Standard Retail European Article Number)</option>
                  <option value="code39">Code 39 (Classic Industrial)</option>
                  <option value="qr_code">QR Code (2D Matrix with Fabric URL/Roll details)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Barcode Line Width Density
                </label>
                <select
                  value={industrial.barcodeLineWidth}
                  onChange={(e) => updateIndustrial({ barcodeLineWidth: e.target.value as any })}
                  className="w-full text-xs font-semibold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-amber-500"
                >
                  <option value="thin">Thin (1x Bar Width - for small 38mm tags)</option>
                  <option value="medium">Medium (2x Bar Width - optimal 50mm tags)</option>
                  <option value="thick">Thick (3x Bar Width - master cartons / bales)</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: LABEL GEOMETRY & VISIBILITY DEFAULTS */}
      {subSection === 'geometry' && (
        <div className="space-y-4 animate-fadeIn">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <span>Label Media Geometry & Content Fields</span>
                <span className="text-[10px] font-mono bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded">
                  Physical Dimensions
                </span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Select physical tag dimensions, configure multi-column roll layouts, and choose which fabric metadata to print on tags.
              </p>
            </div>

            {/* Dimension Preset Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {[
                { id: 'tag_50x25', name: '50 × 25 mm', desc: 'Standard Roll Tag' },
                { id: 'swatch_60x40', name: '60 × 40 mm', desc: 'Fabric Swatch Tag' },
                { id: 'bale_100x60', name: '100 × 60 mm', desc: 'Master Bale / Carton' },
                { id: 'tag_38x25', name: '38 × 25 mm', desc: 'Compact 1.5" Tag' },
                { id: 'tag_50x35', name: '50 × 35 mm', desc: 'Dual Shelf Label' },
                { id: 'sheet_a4_24', name: 'A4 (24-Up)', desc: '3 × 8 Sheet Grid' },
                { id: 'custom', name: 'Custom Size', desc: 'User-specified mm' },
              ].map((preset) => {
                const isSelected = industrial.labelPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => updateIndustrial({ labelPreset: preset.id as any })}
                    className={`p-2.5 rounded-lg border text-center transition-all ${
                      isSelected
                        ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-400/20 shadow-xs'
                        : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-mono font-bold text-xs text-slate-900">{preset.name}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{preset.desc}</div>
                  </button>
                );
              })}
            </div>

            {/* Custom Dimension Inputs if selected */}
            {industrial.labelPreset === 'custom' && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Label Width (mm)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={150}
                    value={industrial.customWidthMm}
                    onChange={(e) => updateIndustrial({ customWidthMm: parseInt(e.target.value) || 50 })}
                    className="w-full text-xs font-mono font-bold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Label Height (mm)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={200}
                    value={industrial.customHeightMm}
                    onChange={(e) => updateIndustrial({ customHeightMm: parseInt(e.target.value) || 25 })}
                    className="w-full text-xs font-mono font-bold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Roll Columns (Up)
                  </label>
                  <select
                    value={industrial.columnsCount}
                    onChange={(e) => updateIndustrial({ columnsCount: parseInt(e.target.value) as any })}
                    className="w-full text-xs font-bold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                  >
                    <option value={1}>1-Up (Single column roll)</option>
                    <option value={2}>2-Up (Double column roll)</option>
                    <option value={3}>3-Up (Triple column roll)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Horizontal Gap (mm)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={industrial.horizontalGapMm}
                    onChange={(e) => updateIndustrial({ horizontalGapMm: parseFloat(e.target.value) || 2 })}
                    className="w-full text-xs font-mono font-bold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            )}

            {/* Label Content Visibility Defaults */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider block">
                Default Label Content & Field Visibility
              </span>
              <p className="text-xs text-slate-500">
                Configure which items appear by default on printed tags (can also be customized individually at time of printing).
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 pt-1">
                {[
                  { label: 'Store / Mill Name', key: 'defaultShowStoreName' },
                  { label: 'Fabric Name', key: 'defaultShowItemName' },
                  { label: 'Item Code / SKU', key: 'defaultShowItemCode' },
                  { label: 'Category & Weave', key: 'defaultShowCategory' },
                  { label: 'Fabric Width (Inches)', key: 'defaultShowWidth' },
                  { label: 'Color / Shade', key: 'defaultShowColor' },
                  { label: 'Roll & Batch ID', key: 'defaultShowRollBatch' },
                  { label: 'HSN / Tax Code', key: 'defaultShowHsnCode' },
                  { label: 'Retail Price (MRP)', key: 'defaultShowRetailPrice' },
                  { label: 'Secret Price Cipher', key: 'defaultShowPriceCipher' },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-100 transition-colors text-xs text-slate-800"
                  >
                    <input
                      type="checkbox"
                      checked={(industrial as any)[item.key] !== false}
                      onChange={(e) => updateIndustrial({ [item.key]: e.target.checked } as any)}
                      className="rounded border-slate-300 text-amber-600 focus:ring-amber-500 w-4 h-4"
                    />
                    <span className="font-medium text-[11px]">{item.label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Label Border Guide */}
            <div className="flex items-center gap-3 pt-2">
              <span className="text-xs font-bold text-slate-700">Label Cut Guide Border:</span>
              <select
                value={industrial.borderStyle}
                onChange={(e) => updateIndustrial({ borderStyle: e.target.value as any })}
                className="text-xs font-semibold px-2.5 py-1 bg-white border border-slate-300 rounded-lg"
              >
                <option value="none">None (Standard Die-cut roll labels)</option>
                <option value="solid_hairline">Solid Hairline (Clean border box)</option>
                <option value="dashed">Dashed Guide (For manual scissor cutting)</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: RAW INDUSTRIAL COMMANDS (ZPL / TSPL) */}
      {subSection === 'scripts' && (
        <div className="space-y-4 animate-fadeIn">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span>Raw Industrial Programming Command Scripts</span>
                  <span className="text-[10px] font-mono bg-purple-50 text-purple-700 border border-purple-200 px-2 py-0.5 rounded">
                    ZPL II & TSPL / TSPL2
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Direct thermal printers can receive native machine language commands for maximum printing speed without browser drivers.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyScript('zpl')}
                  className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 transition-colors"
                >
                  {copiedScriptType === 'zpl' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedScriptType === 'zpl' ? 'Copied ZPL!' : 'Copy Zebra ZPL II Script'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleCopyScript('tspl')}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 transition-colors"
                >
                  {copiedScriptType === 'tspl' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedScriptType === 'tspl' ? 'Copied TSPL!' : 'Copy TSC TSPL Script'}</span>
                </button>
              </div>
            </div>

            {/* Code Previews */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
              <div className="bg-slate-950 text-slate-200 p-3 rounded-xl font-mono text-[11px] overflow-auto max-h-64 border border-slate-800">
                <div className="text-amber-400 font-bold mb-1 pb-1 border-b border-slate-800 flex items-center justify-between">
                  <span>Zebra ZPL II (Zebra ZD220 / ZD420 / ZT410)</span>
                  <span className="text-[10px] text-slate-400">Native Command</span>
                </div>
                <pre>{generateZplScript([{ fabric: sampleFabric, quantity: 1 }], formSettings, {
                  preset: industrial.labelPreset,
                  showPrice: industrial.defaultShowRetailPrice,
                  showWidth: industrial.defaultShowWidth,
                  showColor: industrial.defaultShowColor,
                  showCategory: industrial.defaultShowCategory,
                  showRollBatch: industrial.defaultShowRollBatch,
                  showHsnCode: industrial.defaultShowHsnCode,
                  showStoreName: industrial.defaultShowStoreName,
                  showBarcodeNumber: industrial.showHumanReadableText,
                  showPriceCipher: industrial.defaultShowPriceCipher && cipher.enabled,
                })}</pre>
              </div>

              <div className="bg-slate-950 text-slate-200 p-3 rounded-xl font-mono text-[11px] overflow-auto max-h-64 border border-slate-800">
                <div className="text-indigo-400 font-bold mb-1 pb-1 border-b border-slate-800 flex items-center justify-between">
                  <span>TSC TSPL / TSPL2 (TSC TE244 / TTP-244 Pro / DA210)</span>
                  <span className="text-[10px] text-slate-400">Native Command</span>
                </div>
                <pre>{generateTsplScript([{ fabric: sampleFabric, quantity: 1 }], formSettings, {
                  preset: industrial.labelPreset,
                  showPrice: industrial.defaultShowRetailPrice,
                  showWidth: industrial.defaultShowWidth,
                  showColor: industrial.defaultShowColor,
                  showCategory: industrial.defaultShowCategory,
                  showRollBatch: industrial.defaultShowRollBatch,
                  showHsnCode: industrial.defaultShowHsnCode,
                  showStoreName: industrial.defaultShowStoreName,
                  showBarcodeNumber: industrial.showHumanReadableText,
                  showPriceCipher: industrial.defaultShowPriceCipher && cipher.enabled,
                })}</pre>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* LIVE PHYSICAL LABEL PREVIEW CARD */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 text-slate-600" />
            <span className="text-xs font-bold text-slate-900 uppercase tracking-tight">
              Live Scaled Label Visual Preview
            </span>
            <span className="text-[10px] font-mono text-slate-500">
              ({industrial.labelPreset.replace('_', ' ')})
            </span>
          </div>

          <div className="flex items-center gap-2 text-[10px] text-slate-500">
            <span>Updates in real-time as you tweak settings</span>
          </div>
        </div>

        {/* Physical Tag Simulation */}
        <div className="p-6 bg-slate-100 rounded-xl flex justify-center items-center">
          <div
            className="bg-white text-black p-3 shadow-md rounded-xs flex flex-col justify-between overflow-hidden border border-slate-300"
            style={{
              width: industrial.labelPreset === 'bale_100x60' ? '360px' : industrial.labelPreset === 'swatch_60x40' ? '280px' : '230px',
              minHeight: industrial.labelPreset === 'bale_100x60' ? '210px' : industrial.labelPreset === 'swatch_60x40' ? '170px' : '125px',
            }}
          >
            {industrial.defaultShowStoreName && (
              <div className="text-center font-extrabold uppercase text-[10px] tracking-wider text-slate-800 truncate">
                {cipher.organizationNameInBarcode || formSettings.businessName || 'Store'}
              </div>
            )}

            {industrial.defaultShowItemName && (
              <div className="text-center font-bold text-xs text-black truncate mt-0.5">
                {sampleFabric.name}
              </div>
            )}

            {/* Simulated Barcode Lines */}
            <div className="my-1.5 text-center">
              <div className="inline-flex items-center justify-center gap-0.5 bg-white px-2 py-1">
                {/* SVG Barcode Representation */}
                <div className="flex items-end h-8 gap-[1.5px]">
                  {[3, 1, 2, 1, 3, 2, 1, 2, 3, 1, 1, 3, 2, 1, 3, 1, 2, 3, 1, 2, 3, 1, 1, 2, 3, 1, 2, 1, 3].map((w, i) => (
                    <div
                      key={i}
                      className="bg-black"
                      style={{
                        width: `${w}px`,
                        height: i % 4 === 0 ? '100%' : '88%',
                      }}
                    />
                  ))}
                </div>
              </div>
              {industrial.showHumanReadableText && (
                <div className="text-[10px] font-mono font-bold text-slate-800 tracking-wider">
                  {sampleFabric.barcode || sampleFabric.code}
                </div>
              )}
            </div>

            {/* Meta Row: SKU, Category, Width, Secret Cost Code */}
            <div className="flex items-center justify-between text-[10px] font-semibold text-slate-800 px-0.5 gap-1">
              {industrial.defaultShowItemCode && (
                <span className="font-mono font-bold">[{sampleFabric.code}]</span>
              )}
              {industrial.defaultShowCategory && (
                <span className="bg-slate-100 px-1 rounded text-[9px] truncate">{sampleFabric.category}</span>
              )}
              {industrial.defaultShowWidth && sampleFabric.widthInches && (
                <span className="text-[9px]">{sampleFabric.widthInches}" W</span>
              )}
              {industrial.defaultShowPriceCipher && cipher.enabled && (
                <span
                  className="font-mono font-extrabold text-[9px] bg-black text-white px-1.5 py-0.5 rounded tracking-wider"
                  title="Secret Cost Code Cipher"
                >
                  {encodePriceToCipher(sampleFabric.costPrice, cipher)}
                </span>
              )}
            </div>

            {/* Bottom Row: Roll ID & Retail Price */}
            <div className="flex items-center justify-between border-t border-black pt-1 mt-1 text-[10px]">
              {industrial.defaultShowRollBatch ? (
                <span className="font-mono text-[9px] text-slate-700">
                  Roll: {sampleFabric.rollId || 'STD'} • {sampleFabric.batchNumber || 'B-01'}
                </span>
              ) : industrial.defaultShowColor ? (
                <span className="text-[9px] text-slate-700">{sampleFabric.color}</span>
              ) : (
                <span />
              )}

              {industrial.defaultShowRetailPrice && (
                <span className="font-extrabold text-xs font-mono text-black">
                  {getCurrencySymbol(formSettings)}{Number(sampleFabric.retailPrice || 0).toFixed(2)}/{sampleFabric.unit || 'm'}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Save Button Footer */}
      <div className="flex items-center justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={() => {
            onSave();
            triggerSuccess('Barcode and Secret Price Cipher settings saved successfully!');
          }}
          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-sm transition-colors"
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>Save All Barcode & Cipher Settings</span>
        </button>
      </div>
    </div>
  );
};
