import React, { useState, useMemo, useEffect } from 'react';
import {
  Printer,
  X,
  RotateCcw,
  Check,
  Sparkles,
  Tag,
  Sliders,
  Save,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Settings,
  ShieldCheck,
  Layers,
  Plus,
  Minus,
  Copy,
} from 'lucide-react';
import { StoreSettings, Location, IndustrialBarcodeSettings, BarcodeCipherSettings } from '../../types';
import {
  BarcodePrintItem,
  BarcodePrintOptions,
  executePrintBarcodes,
  generateBarcodeSvg,
  encodePriceToCipher,
} from '../../utils/printBarcodes';
import { useApp } from '../../context/AppContext';

interface PrePrintAdjusterModalProps {
  isOpen: boolean;
  onClose: () => void;
  itemsToPrint: BarcodePrintItem[];
  storeSettings: StoreSettings;
  currentLocation: Location;
  onPrintExecuted: (totalCount: number) => void;
  onUpdateQuantities?: (quantities: Record<string, number>) => void;
  initialFocusTab?: 'layout' | 'stickers_count';
}

export const PrePrintAdjusterModal: React.FC<PrePrintAdjusterModalProps> = ({
  isOpen,
  onClose,
  itemsToPrint,
  storeSettings,
  currentLocation,
  onPrintExecuted,
  onUpdateQuantities,
  initialFocusTab = 'stickers_count',
}) => {
  const { updateStoreSettings } = useApp();
  const industrial = storeSettings.industrialBarcodeSettings;
  const cipher = storeSettings.barcodeCipher;

  // Active adjuster tab: 'stickers_count' | 'layout'
  const [activeAdjusterTab, setActiveAdjusterTab] = useState<'stickers_count' | 'layout'>(
    initialFocusTab
  );

  // Sync initialFocusTab when modal opens
  useEffect(() => {
    if (isOpen) {
      setActiveAdjusterTab(initialFocusTab);
    }
  }, [isOpen, initialFocusTab]);

  // Local sticker quantities per fabricId
  const [localQuantities, setLocalQuantities] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    itemsToPrint.forEach((it) => {
      map[it.fabric.id] = it.quantity || 1;
    });
    return map;
  });

  // Sync local quantities whenever itemsToPrint changes
  useEffect(() => {
    setLocalQuantities((prev) => {
      const next = { ...prev };
      itemsToPrint.forEach((it) => {
        if (next[it.fabric.id] === undefined) {
          next[it.fabric.id] = it.quantity || 1;
        }
      });
      return next;
    });
  }, [itemsToPrint]);

  // Initialize adjustment state from storeSettings defaults or Zebra3 system standard (from Image 2)
  const [params, setParams] = useState({
    pageWidthMm: industrial?.pageWidthMm ?? 112,
    pageHeightMm: industrial?.pageHeightMm ?? 24.5,
    priceFontSize: industrial?.priceFontSize ?? 4,
    barcodeHeight: industrial?.barcodeHeightMm ?? 8,
    codeFontSize: industrial?.codeFontSize ?? 3.2,
    nameFontSize: industrial?.nameFontSize ?? 2.5,
    pcodeFontSize: industrial?.pcodeFontSize ?? 3,
    bnameFontSize: industrial?.bnameFontSize ?? 1.8,
    paddingMm: industrial?.labelPaddingMm ?? 2,
    styleName: industrial?.printStyleName || 'Zebra3',
  });

  // Applied parameters (synced on Apply or changes)
  const [appliedParams, setAppliedParams] = useState(params);

  // Additional System Settings (from Image 1 / System Barcode Settings)
  const [showSystemSettings, setShowSystemSettings] = useState(false);
  const [orgName, setOrgName] = useState<string>(
    cipher?.organizationNameInBarcode || storeSettings.businessName || "ROYAL SILK"
  );
  const [enableOrgName, setEnableOrgName] = useState<boolean>(
    cipher?.enableOrganizationName !== false
  );
  const [enablePriceCode, setEnablePriceCode] = useState<boolean>(
    cipher?.enablePriceCode !== false
  );
  const [enableProductName, setEnableProductName] = useState<boolean>(
    cipher?.enableProductName !== false
  );
  const [enableRetailPrice, setEnableRetailPrice] = useState<boolean>(
    industrial?.defaultShowRetailPrice !== false
  );
  const [enableBarcodeNumber, setEnableBarcodeNumber] = useState<boolean>(
    industrial?.showHumanReadableText !== false
  );
  const [enableEmptyPriceLetter, setEnableEmptyPriceLetter] = useState<boolean>(
    cipher?.enableEmptyPriceLetter !== false
  );
  const [emptyLetter, setEmptyLetter] = useState<string>(cipher?.emptyLetter || 'S');
  const [enableSerialNumber, setEnableSerialNumber] = useState<boolean>(
    cipher?.enableSerialNumber === true
  );
  const [targetPrice, setTargetPrice] = useState<'cost_price' | 'retail_price' | 'wholesale_price'>(
    cipher?.targetPrice || 'cost_price'
  );
  const [barcodeLineWidth, setBarcodeLineWidth] = useState<'thin' | 'medium' | 'thick'>(
    industrial?.barcodeLineWidth || 'medium'
  );
  const [columnsCount, setColumnsCount] = useState<number>(
    params.styleName === 'Zebra3' ? 3 : industrial?.columnsCount || 1
  );

  // Toast feedback
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Effective items incorporating live local sticker counts
  const effectiveItemsToPrint: BarcodePrintItem[] = useMemo(() => {
    return itemsToPrint.map((it) => ({
      fabric: it.fabric,
      quantity: localQuantities[it.fabric.id] ?? it.quantity ?? 1,
    }));
  }, [itemsToPrint, localQuantities]);

  // Total label/sticker count
  const totalLabelCount = useMemo(() => {
    return effectiveItemsToPrint.reduce((acc, it) => acc + (it.quantity || 1), 0);
  }, [effectiveItemsToPrint]);

  // Helper to adjust individual sticker count
  const setSingleItemQty = (fabricId: string, count: number) => {
    const safeCount = Math.max(1, Math.min(500, count || 1));
    const next = { ...localQuantities, [fabricId]: safeCount };
    setLocalQuantities(next);
    if (onUpdateQuantities) {
      onUpdateQuantities(next);
    }
  };

  // Helper to batch set all stickers count
  const setAllStickersCount = (count: number) => {
    const next: Record<string, number> = {};
    itemsToPrint.forEach((it) => {
      next[it.fabric.id] = count;
    });
    setLocalQuantities(next);
    if (onUpdateQuantities) {
      onUpdateQuantities(next);
    }
    showToast(`Set all ${itemsToPrint.length} fabric stickers to ${count} copies each (${itemsToPrint.length * count} total).`);
  };

  // Representative sample product for preview
  const firstItem = itemsToPrint[0]?.fabric;
  const productName = firstItem ? firstItem.name : 'Signature Pant 4018790';
  const productCode = firstItem ? (firstItem.barcode || firstItem.code) : '26905016';
  const productPrice = firstItem ? firstItem.retailPrice : 5295;
  const currency = storeSettings.currencySymbol || 'Rs.';

  // Encoded cipher for sample
  const sampleCipher = useMemo(() => {
    if (!firstItem) return 'BNCY';
    const priceVal =
      targetPrice === 'retail_price'
        ? firstItem.retailPrice
        : targetPrice === 'wholesale_price'
        ? firstItem.wholesalePrice || firstItem.retailPrice * 0.85
        : firstItem.costPrice;

    const testCipher = {
      ...(cipher || {}),
      enabled: true,
      targetPrice,
      enableEmptyPriceLetter,
      emptyLetter,
    } as BarcodeCipherSettings;

    return encodePriceToCipher(priceVal, testCipher) || 'BNCY';
  }, [firstItem, cipher, targetPrice, enableEmptyPriceLetter, emptyLetter]);

  const handleApply = () => {
    setAppliedParams({ ...params });
    showToast('Applied dimensions & font scale to preview!');
  };

  const handleResetDefaults = () => {
    const defaults = {
      pageWidthMm: 112,
      pageHeightMm: 24.5,
      priceFontSize: 4,
      barcodeHeight: 8,
      codeFontSize: 3.2,
      nameFontSize: 2.5,
      pcodeFontSize: 3,
      bnameFontSize: 1.8,
      paddingMm: 2,
      styleName: 'Zebra3',
    };
    setParams(defaults);
    setAppliedParams(defaults);
    setColumnsCount(3);
    setOrgName(cipher?.organizationNameInBarcode || "ROYAL SILK");
    setEnableOrgName(true);
    setEnablePriceCode(true);
    setEnableProductName(true);
    setEnableRetailPrice(true);
    setEnableBarcodeNumber(true);
    showToast('Reset adjuster to system default standards.');
  };

  const handleSaveAsSystemDefaults = () => {
    // Persist to central StoreSettings via updateStoreSettings
    const updatedIndustrial: Partial<IndustrialBarcodeSettings> = {
      ...(storeSettings.industrialBarcodeSettings || {}),
      pageWidthMm: params.pageWidthMm,
      pageHeightMm: params.pageHeightMm,
      priceFontSize: params.priceFontSize,
      barcodeHeightMm: params.barcodeHeight,
      codeFontSize: params.codeFontSize,
      nameFontSize: params.nameFontSize,
      pcodeFontSize: params.pcodeFontSize,
      bnameFontSize: params.bnameFontSize,
      labelPaddingMm: params.paddingMm,
      printStyleName: params.styleName,
      columnsCount,
      barcodeLineWidth,
      defaultShowRetailPrice: enableRetailPrice,
      showHumanReadableText: enableBarcodeNumber,
      defaultShowStoreName: enableOrgName,
      defaultShowPriceCipher: enablePriceCode,
    };

    const updatedCipher: Partial<BarcodeCipherSettings> = {
      ...(storeSettings.barcodeCipher || {}),
      organizationNameInBarcode: orgName,
      enableOrganizationName: enableOrgName,
      enablePriceCode,
      enableProductName,
      enableEmptyPriceLetter,
      emptyLetter,
      enableSerialNumber,
      targetPrice,
    };

    updateStoreSettings({
      industrialBarcodeSettings: updatedIndustrial as IndustrialBarcodeSettings,
      barcodeCipher: updatedCipher as BarcodeCipherSettings,
    });

    showToast('Saved all current settings as System Barcode Defaults!');
  };

  const handleExecutePrint = () => {
    if (effectiveItemsToPrint.length === 0) return;

    const options: BarcodePrintOptions = {
      preset: appliedParams.styleName === 'Zebra3' ? 'custom' : 'custom',
      showPrice: enableRetailPrice,
      showWidth: false,
      showColor: false,
      showCategory: false,
      showRollBatch: false,
      showHsnCode: false,
      showStoreName: enableOrgName,
      showBarcodeNumber: enableBarcodeNumber,
      showPriceCipher: enablePriceCode,
      columnsCount,
      borderStyle: 'solid_hairline',
      customWidthMm: appliedParams.pageWidthMm,
      customHeightMm: appliedParams.pageHeightMm,

      // Live Pre-Print Adjuster parameters
      pageWidthMm: appliedParams.pageWidthMm,
      pageHeightMm: appliedParams.pageHeightMm,
      priceFontSize: appliedParams.priceFontSize,
      barcodeHeight: appliedParams.barcodeHeight,
      codeFontSize: appliedParams.codeFontSize,
      nameFontSize: appliedParams.nameFontSize,
      pcodeFontSize: appliedParams.pcodeFontSize,
      bnameFontSize: appliedParams.bnameFontSize,
      paddingMm: appliedParams.paddingMm,
      styleName: appliedParams.styleName,
      organizationName: orgName,
      enableOrganizationName: enableOrgName,
      enablePriceCode: enablePriceCode,
      enableProductName: enableProductName,
    };

    const success = executePrintBarcodes(effectiveItemsToPrint, options, storeSettings, currentLocation);
    if (success) {
      if (onUpdateQuantities) {
        onUpdateQuantities(localQuantities);
      }
      onPrintExecuted(totalLabelCount);
      onClose();
    }
  };

  if (!isOpen) return null;

  // Scale factor for on-screen millimeter to pixel visualization (~3.8px per mm)
  const scale = 3.8;
  const colCount = Math.max(1, columnsCount);
  const labelWidthPx =
    ((appliedParams.pageWidthMm - appliedParams.paddingMm * 2 - (colCount - 1) * 2) / colCount) * scale;
  const labelHeightPx = appliedParams.pageHeightMm * scale;
  const paddingPx = appliedParams.paddingMm * scale;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-xl shadow-2xl border border-slate-300 w-full max-w-5xl overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[94vh]">
        {/* TOP BAR: Print Information Header & Action Buttons */}
        <div className="p-3 sm:p-3.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight flex items-center gap-1.5">
                <Printer className="w-5 h-5 text-blue-600" />
                <span>Adjust & Preview Barcode Stickers</span>
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-black border border-emerald-300 shadow-xs">
                {totalLabelCount} STICKERS
              </span>
              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-[11px] font-bold border border-blue-200">
                {appliedParams.styleName} ({columnsCount} Col)
              </span>
            </div>
            <div className="text-xs sm:text-sm text-slate-700 font-medium mt-0.5 flex flex-wrap items-center gap-x-2">
              <span>
                Style: <strong className="text-slate-900">{appliedParams.styleName}</strong> | Stickers to Print:{' '}
                <strong className="text-emerald-700 font-black">{totalLabelCount}</strong> | Selected Fabrics:{' '}
                <strong className="text-slate-900">{itemsToPrint.length}</strong>
              </span>
              <span className="text-slate-300 hidden sm:inline">•</span>
              <span>
                Sample: <strong className="text-slate-900">{productName}</strong> ({currency}{productPrice.toFixed(2)})
              </span>
            </div>
          </div>

          {/* Action Buttons (Print Labels, Close, Refresh, Save Defaults) */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            <button
              type="button"
              id="modal-btn-execute-print"
              onClick={handleExecutePrint}
              disabled={totalLabelCount === 0}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-black text-xs sm:text-sm rounded-lg flex items-center gap-1.5 shadow-md shadow-emerald-700/20 border border-emerald-500 transition-all cursor-pointer ring-2 ring-emerald-400/30"
            >
              <Printer className="w-4 h-4" />
              <span>PRINT {totalLabelCount} STICKERS</span>
            </button>

            <button
              type="button"
              onClick={handleSaveAsSystemDefaults}
              title="Save current adjustments as permanent system defaults"
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700 border border-slate-300 font-bold text-xs sm:text-sm rounded-lg flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
            >
              <Save className="w-3.5 h-3.5 text-slate-600" />
              <span className="hidden sm:inline">Save Defaults</span>
            </button>

            <button
              type="button"
              onClick={handleResetDefaults}
              title="Reset Adjuster to Default Dimensions"
              className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700 font-bold text-xs sm:text-sm rounded-lg flex items-center gap-1 border border-slate-300 shadow-xs transition-all cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white font-bold text-xs sm:text-sm rounded-lg flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>Close</span>
            </button>
          </div>
        </div>

        {/* PRIMARY TAB SELECTOR BAR: Stickers Count vs Dimensions & Fonts */}
        <div className="bg-slate-200/80 px-3 py-1.5 border-b border-slate-300 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              id="tab-adjust-stickers-count"
              onClick={() => setActiveAdjusterTab('stickers_count')}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeAdjusterTab === 'stickers_count'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-300'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              <span>Stickers Count & Copies</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  activeAdjusterTab === 'stickers_count'
                    ? 'bg-white text-emerald-700'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {totalLabelCount}
              </span>
            </button>

            <button
              type="button"
              id="tab-adjust-dimensions-layout"
              onClick={() => setActiveAdjusterTab('layout')}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeAdjusterTab === 'layout'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-300'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Label Dimensions & Fonts</span>
            </button>
          </div>

          {/* Toggle Additional System Barcode Settings Accordion */}
          <button
            type="button"
            onClick={() => setShowSystemSettings(!showSystemSettings)}
            className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold rounded-lg text-xs transition-all flex items-center gap-1 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-amber-700" />
            <span>Additional System Settings</span>
            {showSystemSettings ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>

        {/* TAB 1 CONTENT: STICKERS COUNT ADJUSTER */}
        {activeAdjusterTab === 'stickers_count' && (
          <div className="bg-slate-50 p-2.5 sm:p-3 border-b border-slate-300 shrink-0 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-800">
                  Quick Set All Fabrics to:
                </span>
                {[1, 2, 3, 5, 10, 20].map((qty) => (
                  <button
                    key={qty}
                    type="button"
                    onClick={() => setAllStickersCount(qty)}
                    className="px-2.5 py-1 bg-white hover:bg-emerald-50 hover:border-emerald-400 text-slate-800 hover:text-emerald-800 font-extrabold text-xs rounded border border-slate-300 shadow-2xs transition-all cursor-pointer"
                  >
                    {qty} {qty === 1 ? 'copy' : 'copies'}
                  </button>
                ))}
              </div>

              <div className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                <span>Total queued stickers:</span>
                <span className="text-sm font-black text-emerald-700">{totalLabelCount} labels</span>
              </div>
            </div>

            {/* List of Fabrics with quantity steppers */}
            <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-lg bg-white divide-y divide-slate-100 shadow-2xs">
              {itemsToPrint.map((item) => {
                const currentQty = localQuantities[item.fabric.id] ?? item.quantity ?? 1;
                return (
                  <div
                    key={item.fabric.id}
                    className="p-2 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 truncate">
                        {item.fabric.name}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono flex items-center gap-2">
                        <span>Code: {item.fabric.code}</span>
                        {item.fabric.barcode && <span>• Barcode: {item.fabric.barcode}</span>}
                        <span>• Price: {currency}{item.fabric.retailPrice.toFixed(2)}</span>
                      </div>
                    </div>

                    {/* Quantity Stepper */}
                    <div className="flex items-center gap-1 shrink-0 bg-slate-100 p-0.5 rounded-lg border border-slate-300">
                      <button
                        type="button"
                        onClick={() => setSingleItemQty(item.fabric.id, currentQty - 1)}
                        disabled={currentQty <= 1}
                        className="w-6 h-6 flex items-center justify-center rounded bg-white hover:bg-slate-200 text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-all"
                        title="Decrease 1 sticker"
                      >
                        <Minus className="w-3 h-3" />
                      </button>

                      <input
                        type="number"
                        min="1"
                        max="500"
                        value={currentQty}
                        onChange={(e) =>
                          setSingleItemQty(item.fabric.id, parseInt(e.target.value) || 1)
                        }
                        className="w-12 h-6 px-1 text-center font-black text-slate-900 bg-white border border-slate-200 rounded text-xs focus:ring-1 focus:ring-emerald-500"
                      />

                      <button
                        type="button"
                        onClick={() => setSingleItemQty(item.fabric.id, currentQty + 1)}
                        className="w-6 h-6 flex items-center justify-center rounded bg-white hover:bg-slate-200 text-slate-700 cursor-pointer transition-all"
                        title="Increase 1 sticker"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <span className="text-[10px] font-bold text-slate-500 px-1">
                        pcs
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2 CONTENT: DIMENSIONS & FONTS ADJUSTER (Image 2 exact controls) */}
        {activeAdjusterTab === 'layout' && (
          <div className="bg-slate-100 p-2.5 sm:p-3 border-b border-slate-300 shrink-0">
            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 text-xs">
              {/* Page W (mm) */}
              <div className="flex items-center gap-1">
                <label className="font-bold text-slate-800 whitespace-nowrap">Page W (mm):</label>
                <input
                  type="number"
                  step="0.5"
                  value={params.pageWidthMm}
                  onChange={(e) => setParams({ ...params, pageWidthMm: parseFloat(e.target.value) || 112 })}
                  className="w-16 px-2 py-1 bg-white border border-slate-300 rounded font-bold text-slate-900 text-center focus:ring-1 focus:ring-blue-500"
                />
              </div>

              {/* Page H (mm) */}
              <div className="flex items-center gap-1">
                <label className="font-bold text-slate-800 whitespace-nowrap">Page H (mm):</label>
                <input
                  type="number"
                  step="0.5"
                  value={params.pageHeightMm}
                  onChange={(e) => setParams({ ...params, pageHeightMm: parseFloat(e.target.value) || 24.5 })}
                  className="w-16 px-2 py-1 bg-white border border-slate-300 rounded font-bold text-slate-900 text-center focus:ring-1 focus:ring-blue-500"
                />
              </div>

              {/* Price Font */}
              <div className="flex items-center gap-1">
                <label className="font-bold text-slate-800 whitespace-nowrap">Price Font:</label>
                <input
                  type="number"
                  step="0.1"
                  value={params.priceFontSize}
                  onChange={(e) => setParams({ ...params, priceFontSize: parseFloat(e.target.value) || 4 })}
                  className="w-14 px-2 py-1 bg-white border border-slate-300 rounded font-bold text-slate-900 text-center focus:ring-1 focus:ring-blue-500"
                />
              </div>

              {/* Barcode H */}
              <div className="flex items-center gap-1">
                <label className="font-bold text-slate-800 whitespace-nowrap">Barcode H:</label>
                <input
                  type="number"
                  step="0.5"
                  value={params.barcodeHeight}
                  onChange={(e) => setParams({ ...params, barcodeHeight: parseFloat(e.target.value) || 8 })}
                  className="w-14 px-2 py-1 bg-white border border-slate-300 rounded font-bold text-slate-900 text-center focus:ring-1 focus:ring-blue-500"
                />
              </div>

              {/* Code Font */}
              <div className="flex items-center gap-1">
                <label className="font-bold text-slate-800 whitespace-nowrap">Code Font:</label>
                <input
                  type="number"
                  step="0.1"
                  value={params.codeFontSize}
                  onChange={(e) => setParams({ ...params, codeFontSize: parseFloat(e.target.value) || 3.2 })}
                  className="w-14 px-2 py-1 bg-white border border-slate-300 rounded font-bold text-slate-900 text-center focus:ring-1 focus:ring-blue-500"
                />
              </div>

              {/* Name Font */}
              <div className="flex items-center gap-1">
                <label className="font-bold text-slate-800 whitespace-nowrap">Name Font:</label>
                <input
                  type="number"
                  step="0.1"
                  value={params.nameFontSize}
                  onChange={(e) => setParams({ ...params, nameFontSize: parseFloat(e.target.value) || 2.5 })}
                  className="w-14 px-2 py-1 bg-white border border-slate-300 rounded font-bold text-slate-900 text-center focus:ring-1 focus:ring-blue-500"
                />
              </div>

              {/* PCode Font */}
              <div className="flex items-center gap-1">
                <label className="font-bold text-slate-800 whitespace-nowrap">PCode Font:</label>
                <input
                  type="number"
                  step="0.1"
                  value={params.pcodeFontSize}
                  onChange={(e) => setParams({ ...params, pcodeFontSize: parseFloat(e.target.value) || 3 })}
                  className="w-14 px-2 py-1 bg-white border border-slate-300 rounded font-bold text-slate-900 text-center focus:ring-1 focus:ring-blue-500"
                />
              </div>

              {/* BName Font */}
              <div className="flex items-center gap-1">
                <label className="font-bold text-slate-800 whitespace-nowrap">BName Font:</label>
                <input
                  type="number"
                  step="0.1"
                  value={params.bnameFontSize}
                  onChange={(e) => setParams({ ...params, bnameFontSize: parseFloat(e.target.value) || 1.8 })}
                  className="w-14 px-2 py-1 bg-white border border-slate-300 rounded font-bold text-slate-900 text-center focus:ring-1 focus:ring-blue-500"
                />
              </div>

              {/* Padding */}
              <div className="flex items-center gap-1">
                <label className="font-bold text-slate-800 whitespace-nowrap">Padding:</label>
                <input
                  type="number"
                  step="0.5"
                  value={params.paddingMm}
                  onChange={(e) => setParams({ ...params, paddingMm: parseFloat(e.target.value) || 2 })}
                  className="w-14 px-2 py-1 bg-white border border-slate-300 rounded font-bold text-slate-900 text-center focus:ring-1 focus:ring-blue-500"
                />
              </div>

              {/* Apply Button */}
              <button
                type="button"
                onClick={handleApply}
                className="px-3.5 py-1 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-bold rounded text-xs transition-all shadow-xs flex items-center gap-1 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Apply</span>
              </button>
            </div>
          </div>
        )}

        {/* EXPANDABLE: ADDITIONAL SYSTEM SETTINGS (From Image 1 & System Config) */}
        {showSystemSettings && (
          <div className="p-3 bg-amber-50/50 border-b border-amber-200 shadow-xs space-y-3 animate-in fade-in duration-150 text-xs shrink-0">
            <div className="flex items-center justify-between border-b border-amber-200/70 pb-1.5">
              <span className="font-bold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                <span>System Barcode Generator & Layout Controls</span>
              </span>
              <span className="text-[10px] text-slate-500">
                Toggles and variables from System Settings mapped live to this print job
              </span>
            </div>

            {/* Row 1: Org Name, Style Preset, Columns, Target Price */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="font-bold text-slate-700 block mb-0.5">
                  Organization Name (BName)
                </label>
                <input
                  type="text"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="e.g. ROYAL SILK"
                  className="w-full px-2 py-1 bg-white border border-slate-300 rounded font-bold text-slate-900 focus:bg-white"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-0.5">Style / Preset</label>
                <select
                  value={params.styleName}
                  onChange={(e) => {
                    const style = e.target.value;
                    setParams((p) => ({ ...p, styleName: style }));
                    if (style === 'Zebra3') {
                      setColumnsCount(3);
                      setParams((p) => ({ ...p, pageWidthMm: 112, pageHeightMm: 24.5 }));
                    } else if (style === 'tag_50x25') {
                      setColumnsCount(1);
                      setParams((p) => ({ ...p, pageWidthMm: 50, pageHeightMm: 25 }));
                    } else if (style === 'tag_38x25') {
                      setColumnsCount(1);
                      setParams((p) => ({ ...p, pageWidthMm: 38, pageHeightMm: 25 }));
                    } else if (style === 'tag_100x50') {
                      setColumnsCount(1);
                      setParams((p) => ({ ...p, pageWidthMm: 100, pageHeightMm: 50 }));
                    }
                  }}
                  className="w-full px-2 py-1 bg-white border border-slate-300 rounded font-semibold text-slate-900 focus:bg-white"
                >
                  <option value="Zebra3">Zebra3 (3-across Jewelry/Tag 112×24.5mm)</option>
                  <option value="tag_50x25">Tag 50×25mm (1 Column Roll)</option>
                  <option value="tag_38x25">Tag 38×25mm (1 Column Compact)</option>
                  <option value="tag_100x50">Master Tag 100×50mm (Master Bale)</option>
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-0.5">Columns Across</label>
                <select
                  value={columnsCount}
                  onChange={(e) => setColumnsCount(parseInt(e.target.value) || 1)}
                  className="w-full px-2 py-1 bg-white border border-slate-300 rounded font-semibold text-slate-900 focus:bg-white"
                >
                  <option value="1">1 Column (Single Roll)</option>
                  <option value="2">2 Columns (Dual Roll)</option>
                  <option value="3">3 Columns (3-Across Zebra Butterfly)</option>
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-0.5">
                  Cipher Source (PCode)
                </label>
                <select
                  value={targetPrice}
                  onChange={(e) => setTargetPrice(e.target.value as any)}
                  className="w-full px-2 py-1 bg-white border border-slate-300 rounded font-semibold text-slate-900 focus:bg-white"
                >
                  <option value="cost_price">Cost Price (Encrypted Floor Rate)</option>
                  <option value="retail_price">Retail Price (Encrypted MRP)</option>
                  <option value="wholesale_price">Wholesale B2B Price</option>
                </select>
              </div>
            </div>

            {/* Row 2: Visual Toggles (From Image 1 System Toggles) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1 border-t border-amber-200/50">
              <label className="flex items-center gap-1.5 p-1.5 bg-white rounded border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableOrgName}
                  onChange={(e) => setEnableOrgName(e.target.checked)}
                  className="w-3.5 h-3.5 rounded text-blue-600"
                />
                <span className="text-[11px] font-bold text-slate-800">Org Name (BName)</span>
              </label>

              <label className="flex items-center gap-1.5 p-1.5 bg-white rounded border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enablePriceCode}
                  onChange={(e) => setEnablePriceCode(e.target.checked)}
                  className="w-3.5 h-3.5 rounded text-blue-600"
                />
                <span className="text-[11px] font-bold text-slate-800">Price Code (PCode)</span>
              </label>

              <label className="flex items-center gap-1.5 p-1.5 bg-white rounded border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableRetailPrice}
                  onChange={(e) => setEnableRetailPrice(e.target.checked)}
                  className="w-3.5 h-3.5 rounded text-blue-600"
                />
                <span className="text-[11px] font-bold text-slate-800">Retail Price (MRP)</span>
              </label>

              <label className="flex items-center gap-1.5 p-1.5 bg-white rounded border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableProductName}
                  onChange={(e) => setEnableProductName(e.target.checked)}
                  className="w-3.5 h-3.5 rounded text-blue-600"
                />
                <span className="text-[11px] font-bold text-slate-800">Product Name</span>
              </label>

              <label className="flex items-center gap-1.5 p-1.5 bg-white rounded border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableBarcodeNumber}
                  onChange={(e) => setEnableBarcodeNumber(e.target.checked)}
                  className="w-3.5 h-3.5 rounded text-blue-600"
                />
                <span className="text-[11px] font-bold text-slate-800">Barcode Text (Code)</span>
              </label>

              <label className="flex items-center gap-1.5 p-1.5 bg-white rounded border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableEmptyPriceLetter}
                  onChange={(e) => setEnableEmptyPriceLetter(e.target.checked)}
                  className="w-3.5 h-3.5 rounded text-blue-600"
                />
                <span className="text-[11px] font-bold text-slate-800">Empty Letter ({emptyLetter})</span>
              </label>
            </div>
          </div>
        )}

        {/* PREVIEW CONTAINER: Accurate 3-across or multi-column Tag Rendering */}
        <div className="p-4 sm:p-6 bg-slate-50 overflow-x-auto flex-1 flex flex-col justify-center items-center">
          <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500 w-full max-w-2xl">
            <span>
              Live Pre-Print Preview (Total Page: {appliedParams.pageWidthMm}mm × {appliedParams.pageHeightMm}mm)
            </span>
            <span>
              Calculated tag size: ~{((appliedParams.pageWidthMm - appliedParams.paddingMm * 2 - (colCount - 1) * 2) / colCount).toFixed(1)}mm × {appliedParams.pageHeightMm}mm each
            </span>
          </div>

          <div className="flex justify-center w-full">
            {/* Page Row Container */}
            <div
              className="bg-white border-2 border-dashed border-slate-300 rounded-sm shadow-md flex gap-2 justify-center items-center overflow-hidden"
              style={{
                width: `${appliedParams.pageWidthMm * scale}px`,
                height: `${appliedParams.pageHeightMm * scale}px`,
                maxWidth: '100%',
                boxSizing: 'border-box',
                padding: `${paddingPx}px`,
              }}
            >
              {Array.from({ length: colCount }).map((_, tagIndex) => {
                const currentItem = itemsToPrint[tagIndex]?.fabric || firstItem;
                const tagProductName = currentItem ? currentItem.name : productName;
                const tagBarcode = currentItem ? (currentItem.barcode || currentItem.code) : productCode;
                const tagPrice = currentItem ? currentItem.retailPrice : productPrice;

                return (
                  <div
                    key={tagIndex}
                    className="border border-slate-400 bg-white flex flex-col justify-between overflow-hidden relative select-none"
                    style={{
                      width: `${labelWidthPx}px`,
                      height: '100%',
                      padding: `${appliedParams.paddingMm * 2.5}px`,
                      boxSizing: 'border-box',
                    }}
                  >
                    {/* TOP: RETAIL PRICE */}
                    {enableRetailPrice && (
                      <div
                        className="text-center font-black text-slate-950 tracking-tight"
                        style={{
                          fontSize: `${appliedParams.priceFontSize * scale * 0.9}px`,
                          lineHeight: 1.1,
                        }}
                      >
                        {currency}
                        {(tagPrice ?? 0).toLocaleString('en-IN', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </div>
                    )}

                    {/* MIDDLE ROW: ORG NAME (LEFT) | BARCODE + CODE (CENTER) | CIPHER (RIGHT) */}
                    <div className="flex items-center justify-between w-full flex-1 my-0.5 overflow-hidden">
                      {/* Left: Organization Name (vertical text) */}
                      {enableOrgName && (
                        <div
                          className="font-bold text-slate-900 uppercase tracking-widest text-center"
                          style={{
                            writingMode: 'vertical-rl',
                            fontSize: `${appliedParams.bnameFontSize * scale * 0.95}px`,
                            lineHeight: 1,
                            letterSpacing: '0.5px',
                          }}
                        >
                          {orgName}
                        </div>
                      )}

                      {/* Center: Barcode graphic & Code */}
                      <div className="flex flex-col items-center justify-center flex-1 px-1 min-w-0">
                        <div
                          className="w-full flex items-center justify-center overflow-hidden"
                          style={{
                            height: `${appliedParams.barcodeHeight * scale * 0.9}px`,
                          }}
                          dangerouslySetInnerHTML={{
                            __html: generateBarcodeSvg(tagBarcode, 130, Math.round(appliedParams.barcodeHeight * scale * 0.9), false),
                          }}
                        />
                        {enableBarcodeNumber && (
                          <div
                            className="font-mono font-bold text-slate-900 text-center tracking-wider"
                            style={{
                              fontSize: `${appliedParams.codeFontSize * scale * 0.9}px`,
                              lineHeight: 1.1,
                              marginTop: '1px',
                            }}
                          >
                            {tagBarcode}
                          </div>
                        )}
                      </div>

                      {/* Right: Secret Price Cipher Code (vertical text) */}
                      {enablePriceCode && (
                        <div
                          className="font-mono font-black text-slate-950 tracking-wider text-center"
                          style={{
                            writingMode: 'vertical-rl',
                            fontSize: `${appliedParams.pcodeFontSize * scale * 0.95}px`,
                            lineHeight: 1,
                          }}
                        >
                          {sampleCipher}
                        </div>
                      )}
                    </div>

                    {/* BOTTOM: PRODUCT NAME */}
                    {enableProductName && (
                      <div
                        className="text-center font-bold text-slate-900 truncate"
                        style={{
                          fontSize: `${appliedParams.nameFontSize * scale * 0.9}px`,
                          lineHeight: 1.1,
                        }}
                      >
                        {tagProductName}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-4 text-center text-slate-400 text-[11px] flex items-center justify-center gap-2">
            <span>Thermal Head Spooler Calibration</span>
            <span>•</span>
            <span>Live Sticker Count: {totalLabelCount} labels</span>
            <span>•</span>
            <span>Accurate to 0.1mm hardware thermal pitch</span>
          </div>
        </div>

        {/* Toast Notification */}
        {toastMessage && (
          <div className="bg-slate-900 text-white px-4 py-2 text-xs font-bold flex items-center justify-between border-t border-slate-700 shrink-0 animate-in slide-in-from-bottom duration-150">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>{toastMessage}</span>
            </div>
            <button onClick={() => setToastMessage(null)} className="text-slate-400 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
