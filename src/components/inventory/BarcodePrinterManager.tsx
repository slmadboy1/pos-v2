import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { FabricItem } from '../../types';
import {
  BarcodePrintItem,
  BarcodePrintOptions,
  BarcodeLabelPreset,
  BARCODE_LABEL_PRESETS,
  MAX_BARCODE_COPIES_PER_ITEM,
  resolveEffectiveBarcodeOptions,
  executePrintBarcodes,
  generateBarcodeSvg,
  encodePriceToCipher,
  generateZplScript,
  generateTsplScript,
} from '../../utils/printBarcodes';
import { sendRawLabelPrinterCommand } from '../../utils/hardwareBridge';
import { PrePrintAdjusterModal } from './PrePrintAdjusterModal';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  Barcode,
  Printer,
  Search,
  Filter,
  CheckSquare,
  Square,
  Sparkles,
  Sliders,
  Layers,
  Tag,
  ArrowLeft,
  RotateCcw,
  CheckCircle2,
  Info,
} from 'lucide-react';

interface BarcodePrinterManagerProps {
  initialFabricId?: string;
  onBackToInventory?: () => void;
}

export const BarcodePrinterManager: React.FC<BarcodePrinterManagerProps> = ({
  initialFabricId,
  onBackToInventory,
}) => {
  const { fabrics, storeSettings, currentLocation, checkModuleFeature } = useApp();

  const canPrintTags = checkModuleFeature('barcodes', 'print_tags');
  const canSeePriceCipher = checkModuleFeature('barcodes', 'price_cipher');
  const canEditBarcodeTemplate = checkModuleFeature('barcodes', 'edit_template');

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedWeave, setSelectedWeave] = useState('All');

  // Print quantities mapping: fabricId -> quantity
  const [quantities, setQuantities] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    fabrics.forEach((f) => {
      map[f.id] = f.id === initialFabricId ? 3 : 1;
    });
    return map;
  });

  // Raw draft strings while user is typing in a quantity box so clearing to type "12" doesn't snap to "1"
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});

  // Selected item IDs
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    if (initialFabricId) {
      return new Set([initialFabricId]);
    }
    // Default select first 4 fabrics
    return new Set(fabrics.slice(0, 4).map((f) => f.id));
  });

  // Keep selection synced when navigating in with an initialFabricId or when fabrics finish loading async
  useEffect(() => {
    if (initialFabricId) {
      setSelectedIds((prev) => {
        if (prev.has(initialFabricId)) return prev;
        return new Set([initialFabricId]);
      });
      setQuantities((prev) =>
        prev[initialFabricId] !== undefined ? prev : { ...prev, [initialFabricId]: 1 }
      );
      return;
    }
    setSelectedIds((prev) => {
      if (prev.size > 0 || fabrics.length === 0) return prev;
      return new Set(fabrics.slice(0, 4).map((f) => f.id));
    });
  }, [initialFabricId, fabrics]);

  // Print Settings & Presets
  const [preset, setPreset] = useState<BarcodeLabelPreset>(
    storeSettings.industrialBarcodeSettings?.labelPreset || 'tag_50x25'
  );
  const [showPrice, setShowPrice] = useState(
    storeSettings.industrialBarcodeSettings?.defaultShowRetailPrice ?? true
  );
  const [showWidth, setShowWidth] = useState(
    storeSettings.industrialBarcodeSettings?.defaultShowWidth ?? true
  );
  const [showColor, setShowColor] = useState(
    storeSettings.industrialBarcodeSettings?.defaultShowColor ?? true
  );
  const [showCategory, setShowCategory] = useState(
    storeSettings.industrialBarcodeSettings?.defaultShowCategory ?? true
  );
  const [showRollBatch, setShowRollBatch] = useState(
    storeSettings.industrialBarcodeSettings?.defaultShowRollBatch ?? true
  );
  const [showHsnCode, setShowHsnCode] = useState(
    storeSettings.industrialBarcodeSettings?.defaultShowHsnCode ?? false
  );
  const [showStoreName, setShowStoreName] = useState(
    storeSettings.industrialBarcodeSettings?.defaultShowStoreName ?? true
  );
  const [showBarcodeNumber, setShowBarcodeNumber] = useState(
    storeSettings.industrialBarcodeSettings?.showHumanReadableText ?? true
  );
  const [showPriceCipher, setShowPriceCipher] = useState(
    storeSettings.industrialBarcodeSettings?.defaultShowPriceCipher ??
      storeSettings.barcodeCipher?.enabled ??
      true
  );
  const [showMfdExp, setShowMfdExp] = useState(true);

  // Pre-Print Adjuster Dialog state
  const [showPrePrintModal, setShowPrePrintModal] = useState(false);
  const [prePrintInitialTab, setPrePrintInitialTab] = useState<'layout' | 'stickers_count' | 'sides'>('sides');
  const [toastNotice, setToastNotice] = useState<{ message: string; type: 'success' | 'warning' } | null>(null);

  const triggerNotice = (message: string, type: 'success' | 'warning' = 'success') => {
    setToastNotice({ message, type });
    setTimeout(() => setToastNotice(null), 3000);
  };

  // Categories list from storeSettings
  const categoriesList = useMemo(() => {
    const list = storeSettings.customCategories && storeSettings.customCategories.length > 0
      ? storeSettings.customCategories
      : Array.from(new Set(fabrics.map((f) => f.category)));
    return ['All', ...list];
  }, [storeSettings.customCategories, fabrics]);

  // Weave list from storeSettings
  const weavesList = useMemo(() => {
    const list = storeSettings.customWeaveTypes && storeSettings.customWeaveTypes.length > 0
      ? storeSettings.customWeaveTypes
      : Array.from(new Set(fabrics.map((f) => f.weave)));
    return ['All', ...list];
  }, [storeSettings.customWeaveTypes, fabrics]);

  // Filtered fabrics
  const filteredFabrics = useMemo(() => {
    return fabrics.filter((f) => {
      const q = searchQuery.toLowerCase();
      const matchQuery =
        !q ||
        (f.name && f.name.toLowerCase().includes(q)) ||
        (f.code && f.code.toLowerCase().includes(q)) ||
        (f.barcode && f.barcode.toLowerCase().includes(q)) ||
        (f.rollId && f.rollId.toLowerCase().includes(q)) ||
        (f.category && f.category.toLowerCase().includes(q));

      const matchCat = selectedCategory === 'All' || f.category === selectedCategory;
      const matchWeave = selectedWeave === 'All' || f.weave === selectedWeave;

      return matchQuery && matchCat && matchWeave;
    });
  }, [fabrics, searchQuery, selectedCategory, selectedWeave]);

  // Selection toggle
  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectAll = () => {
    setSelectedIds(new Set(filteredFabrics.map((f) => f.id)));
  };

  const deselectAll = () => {
    setSelectedIds(new Set());
  };

  // Quantity updates (auto-selects row so user can immediately add sticker count without checking first)
  const setItemQty = (id: string, qty: number, autoSelect = true) => {
    const safeQty = Math.max(1, Math.min(MAX_BARCODE_COPIES_PER_ITEM, Math.round(qty || 1)));
    setQuantities((prev) => ({ ...prev, [id]: safeQty }));
    setQtyDrafts((prev) => {
      if (prev[id] === undefined) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (autoSelect) {
      setSelectedIds((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        return next;
      });
    }
  };

  const setAllSelectedQty = (count: number) => {
    const safeQty = Math.max(1, Math.min(MAX_BARCODE_COPIES_PER_ITEM, Math.round(count || 1)));
    setQuantities((prev) => {
      const next = { ...prev };
      selectedIds.forEach((id) => {
        next[id] = safeQty;
      });
      return next;
    });
    setQtyDrafts({});
    triggerNotice(`Set ${selectedIds.size} selected item${selectedIds.size === 1 ? '' : 's'} to ${safeQty} sticker${safeQty === 1 ? '' : 's'} each.`, 'success');
  };

  // Build items array for printing
  const itemsToPrint: BarcodePrintItem[] = useMemo(() => {
    return fabrics
      .filter((f) => selectedIds.has(f.id))
      .map((f) => ({
        fabric: f,
        quantity: quantities[f.id] || 1,
      }));
  }, [fabrics, selectedIds, quantities]);

  const totalLabelCount = useMemo(() => {
    return itemsToPrint.reduce((sum, it) => sum + it.quantity, 0);
  }, [itemsToPrint]);

  const printOptions: BarcodePrintOptions = useMemo(
    () =>
      resolveEffectiveBarcodeOptions(
        {
          preset,
          showPrice,
          showWidth,
          showColor,
          showCategory,
          showRollBatch,
          showHsnCode,
          showStoreName,
          showBarcodeNumber,
          showPriceCipher: canSeePriceCipher && showPriceCipher,
          showMfdExp,
        },
        storeSettings
      ),
    [
      preset,
      showPrice,
      showWidth,
      showColor,
      showCategory,
      showRollBatch,
      showHsnCode,
      showStoreName,
      showBarcodeNumber,
      canSeePriceCipher,
      showPriceCipher,
      showMfdExp,
      storeSettings,
    ]
  );

  const handleExecutePrint = () => {
    if (itemsToPrint.length === 0) {
      triggerNotice('Please select at least one fabric to print barcodes.', 'warning');
      return;
    }
    const success = executePrintBarcodes(itemsToPrint, printOptions, storeSettings, currentLocation);
    if (success) {
      triggerNotice(`Dispatched ${totalLabelCount} barcode label${totalLabelCount > 1 ? 's' : ''} to printer spooler!`, 'success');
    } else {
      triggerNotice('Print dialog was blocked by browser. Allow pop-ups or check downloaded HTML label sheet.', 'warning');
    }
  };

  return (
    <div className="w-full px-3 sm:px-4 py-3 space-y-4">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-200">
        <div className="flex items-center gap-2.5">
          {onBackToInventory && (
            <button
              onClick={onBackToInventory}
              className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 transition-colors"
              title="Return to Inventory"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight flex items-center gap-1.5">
                <Barcode className="w-5 h-5 text-indigo-600" />
                <span>ROLL & BOLT BARCODE PRINTING</span>
              </h1>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                {totalLabelCount} LABELS QUEUED
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Print thermal adhesive roll tags, fabric swatch stickers, or master bale shipping labels.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canEditBarcodeTemplate && (
            <button
              type="button"
              id="btn-setup-barcode-layout"
              onClick={() => {
                setPrePrintInitialTab('sides');
                setShowPrePrintModal(true);
              }}
              className="px-3.5 py-2.5 font-bold rounded-lg text-xs sm:text-sm flex items-center gap-1.5 shadow-xs transition-all border bg-white hover:bg-slate-50 text-slate-800 border-slate-300 cursor-pointer"
              title="Setup layout: what thing which side at what size kind"
            >
              <Sliders className="w-4 h-4 text-indigo-600" />
              <span className="hidden sm:inline">Setup Layout & Sides</span>
              <span className="sm:hidden">Layout</span>
            </button>
          )}

          {canPrintTags && (
            <>
              <button
                type="button"
                onClick={async () => {
                  const script = generateZplScript(itemsToPrint, storeSettings, printOptions);
                  const res = await sendRawLabelPrinterCommand(script);
                  triggerNotice(res.message, res.success ? 'success' : 'warning');
                }}
                disabled={totalLabelCount === 0}
                className="px-3 py-2.5 font-bold rounded-lg text-xs border bg-white hover:bg-slate-50 text-slate-700 border-slate-300 disabled:opacity-50"
                title="Transmit raw Zebra ZPL commands via paired WebUSB/WebSerial printer"
              >
                Send ZPL
              </button>
              <button
                type="button"
                onClick={async () => {
                  const script = generateTsplScript(itemsToPrint, storeSettings, printOptions);
                  const res = await sendRawLabelPrinterCommand(script);
                  triggerNotice(res.message, res.success ? 'success' : 'warning');
                }}
                disabled={totalLabelCount === 0}
                className="px-3 py-2.5 font-bold rounded-lg text-xs border bg-white hover:bg-slate-50 text-slate-700 border-slate-300 disabled:opacity-50"
                title="Transmit raw TSC TSPL commands via paired WebUSB/WebSerial printer"
              >
                Send TSPL
              </button>
              <button
                type="button"
                id="btn-direct-print-barcodes"
                onClick={handleExecutePrint}
                disabled={totalLabelCount === 0}
                className={`px-4 py-2.5 font-black rounded-lg text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-all border ${
                  totalLabelCount > 0
                    ? 'bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white border-emerald-500 shadow-emerald-700/20 ring-2 ring-emerald-400/25 cursor-pointer'
                    : 'bg-slate-200 text-slate-400 border-slate-300 cursor-not-allowed'
                }`}
                title="Print queued barcode stickers immediately"
              >
                <Printer className="w-4 h-4 text-emerald-100" />
                <span>PRINT ({totalLabelCount})</span>
              </button>
              <button
                type="button"
                id="btn-adjust-and-print-stickers"
                onClick={() => {
                  setPrePrintInitialTab('stickers_count');
                  setShowPrePrintModal(true);
                }}
                disabled={totalLabelCount === 0}
                className={`px-3.5 py-2.5 font-bold rounded-lg text-xs sm:text-sm flex items-center gap-1.5 shadow-xs transition-all border ${
                  totalLabelCount > 0
                    ? 'bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white border-indigo-500 cursor-pointer'
                    : 'bg-slate-200 text-slate-400 border-slate-300 cursor-not-allowed'
                }`}
                title="Add sticker counts, adjust layout, and preview before printing"
              >
                <Layers className="w-4 h-4" />
                <span>Add Count & Preview</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Column: Selection & Inventory Browser (7 cols) */}
        <div className="lg:col-span-7 space-y-3">
          {/* Filter and search bar */}
          <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search fabric by name, code, roll ID, or barcode..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-md text-xs focus:ring-1 focus:ring-indigo-500 focus:outline-none"
                />
              </div>

              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-md text-xs bg-white text-slate-700 focus:ring-1 focus:ring-indigo-500 focus:outline-none"
              >
                {categoriesList.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat === 'All' ? 'All Categories' : cat}
                  </option>
                ))}
              </select>

              <select
                value={selectedWeave}
                onChange={(e) => setSelectedWeave(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-md text-xs bg-white text-slate-700 focus:ring-1 focus:ring-indigo-500 focus:outline-none"
              >
                {weavesList.map((w) => (
                  <option key={w} value={w}>
                    {w === 'All' ? 'All Weaves' : w}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-1 border-t border-slate-100">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={selectAll}
                  className="text-indigo-600 hover:text-indigo-800 font-semibold text-[11px] flex items-center gap-1"
                >
                  <CheckSquare className="w-3 h-3" />
                  Select All ({filteredFabrics.length})
                </button>
                <span className="text-slate-300">•</span>
                <button
                  onClick={deselectAll}
                  className="text-slate-500 hover:text-slate-700 text-[11px] flex items-center gap-1"
                >
                  <Square className="w-3 h-3" />
                  Deselect All
                </button>
                {selectedIds.size > 0 && (
                  <>
                    <span className="text-slate-300">•</span>
                    <span className="text-[10px] font-bold text-slate-500 uppercase">Set Qty:</span>
                    {[1, 2, 5, 10, 20].map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setAllSelectedQty(c)}
                        className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-slate-100 hover:bg-indigo-100 hover:text-indigo-800 text-slate-700 border border-slate-200 cursor-pointer"
                      >
                        {c}
                      </button>
                    ))}
                  </>
                )}
              </div>
              <span className="text-[11px] text-slate-500">
                Selected: <strong className="text-slate-800">{selectedIds.size}</strong> of {fabrics.length} fabrics
              </span>
            </div>
          </div>

          {/* Fabric List */}
          <div className="bg-white rounded-lg border border-slate-200 shadow-xs divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
            {filteredFabrics.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs">
                No fabrics match your search filters.
              </div>
            ) : (
              filteredFabrics.map((fabric) => {
                const isSelected = selectedIds.has(fabric.id);
                const qty = quantities[fabric.id] || 1;
                return (
                  <div
                    key={fabric.id}
                    className={`p-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors ${
                      isSelected ? 'bg-indigo-50/30' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        onClick={() => toggleSelect(fabric.id)}
                        className="text-indigo-600 hover:text-indigo-800 transition-colors"
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 fill-indigo-600 text-white" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-300" />
                        )}
                      </button>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-xs text-slate-900 truncate max-w-[200px] sm:max-w-[280px]">
                            {fabric.name}
                          </span>
                          <span className="text-[10px] font-mono font-medium px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 border border-slate-200">
                            {fabric.code}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                          <span>{fabric.category}</span>
                          <span>•</span>
                          <span>{fabric.weave}</span>
                          {fabric.widthInches && (
                            <>
                              <span>•</span>
                              <span>{fabric.widthInches}" W</span>
                            </>
                          )}
                          <span>•</span>
                          <span className="font-mono text-emerald-700 font-semibold">
                            {getCurrencySymbol(storeSettings)}{fabric.retailPrice.toFixed(2)}/{fabric.unit || 'm'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Quantity controls (always active — auto-selects row when adjusting sticker count) */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] text-slate-400 uppercase font-bold">Qty:</span>
                      <div className="flex items-center border border-slate-200 rounded-md bg-white">
                        <button
                          type="button"
                          onClick={() => setItemQty(fabric.id, Math.max(1, qty - 1), true)}
                          className="px-2 py-0.5 text-xs font-bold text-slate-700 hover:bg-slate-100 rounded-l cursor-pointer"
                          title="Decrease sticker count"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min="1"
                          max={MAX_BARCODE_COPIES_PER_ITEM}
                          value={qtyDrafts[fabric.id] ?? String(qty)}
                          onFocus={() => {
                            setQtyDrafts((prev) => ({ ...prev, [fabric.id]: String(qty) }));
                          }}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setQtyDrafts((prev) => ({ ...prev, [fabric.id]: raw }));
                            const parsed = parseInt(raw, 10);
                            if (Number.isFinite(parsed) && parsed >= 1) {
                              setQuantities((prev) => ({
                                ...prev,
                                [fabric.id]: Math.min(MAX_BARCODE_COPIES_PER_ITEM, parsed),
                              }));
                              setSelectedIds((prev) => {
                                if (prev.has(fabric.id)) return prev;
                                const next = new Set(prev);
                                next.add(fabric.id);
                                return next;
                              });
                            }
                          }}
                          onBlur={() => {
                            const raw = qtyDrafts[fabric.id];
                            const parsed = raw !== undefined ? parseInt(raw, 10) : qty;
                            setItemQty(fabric.id, Number.isFinite(parsed) && parsed >= 1 ? parsed : 1, isSelected);
                          }}
                          className="w-12 text-center text-xs py-0.5 font-bold font-mono focus:outline-none focus:ring-1 focus:ring-indigo-500 text-slate-800"
                        />
                        <button
                          type="button"
                          onClick={() => setItemQty(fabric.id, (isSelected ? qty + 1 : Math.max(1, qty)), true)}
                          className="px-2 py-0.5 text-xs font-bold text-slate-700 hover:bg-slate-100 rounded-r cursor-pointer"
                          title="Increase sticker count (auto-selects row)"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Label Settings & Live Preview (5 cols) */}
        <div className="lg:col-span-5 space-y-3">
          {/* Label Presets Card */}
          <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                Label Format & Size
              </span>
              <Sliders className="w-3.5 h-3.5 text-slate-400" />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['tag_50x25', 'tag_38x25', 'tag_50x35', 'swatch_60x40', 'bale_100x60', 'sheet_a4_24'] as BarcodeLabelPreset[]).map(
                (presetKey) => {
                  const spec = BARCODE_LABEL_PRESETS[presetKey];
                  return (
                    <button
                      key={presetKey}
                      onClick={() => setPreset(presetKey)}
                      className={`p-2 rounded-md border text-left text-xs transition-all ${
                        preset === presetKey
                          ? 'border-indigo-600 bg-indigo-50/60 font-bold text-indigo-900'
                          : 'border-slate-200 hover:border-slate-300 text-slate-700'
                      }`}
                    >
                      <div>{spec.label}</div>
                      <div className="text-[10px] text-slate-500 font-normal">{spec.description}</div>
                    </button>
                  );
                }
              )}
            </div>

            {/* Field Toggles */}
            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wide">
                Include on Label:
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-xs">
                {canSeePriceCipher && (
                  <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer col-span-2 bg-amber-50/80 p-1.5 rounded border border-amber-200">
                    <input
                      type="checkbox"
                      checked={showPriceCipher}
                      onChange={(e) => setShowPriceCipher(e.target.checked)}
                      className="rounded text-amber-600 focus:ring-0"
                    />
                    <span className="font-bold text-amber-900 flex items-center justify-between w-full pr-1">
                      <span>Secret Cost Code (Cipher)</span>
                      <span className="text-[9px] font-mono bg-amber-200 text-amber-900 px-1.5 py-0.5 rounded font-extrabold">
                        {storeSettings.barcodeCipher?.presetWord || 'ACTIVE'}
                      </span>
                    </span>
                  </label>
                )}

                <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPrice}
                    onChange={(e) => setShowPrice(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-0"
                  />
                  <span>Retail Price</span>
                </label>
                <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showStoreName}
                    onChange={(e) => setShowStoreName(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-0"
                  />
                  <span>Store Header</span>
                </label>
                <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showRollBatch}
                    onChange={(e) => setShowRollBatch(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-0"
                  />
                  <span>Roll / Batch ID</span>
                </label>
                <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showWidth}
                    onChange={(e) => setShowWidth(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-0"
                  />
                  <span>Fabric Width</span>
                </label>
                <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showCategory}
                    onChange={(e) => setShowCategory(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-0"
                  />
                  <span>Category Tag</span>
                </label>
                <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showBarcodeNumber}
                    onChange={(e) => setShowBarcodeNumber(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-0"
                  />
                  <span>Barcode Human Text</span>
                </label>
                <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showMfdExp}
                    onChange={(e) => setShowMfdExp(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-0"
                  />
                  <span>MFD / EXP Dates</span>
                </label>
              </div>
            </div>
          </div>

          {/* Live Label Preview */}
          <div className="bg-slate-100 p-3 rounded-lg border border-slate-200 shadow-xs space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-700">
              <span className="font-bold uppercase tracking-wide">Live Sticker Preview</span>
              <span className="text-[10px] text-slate-500 font-mono">1:1 Thermal Scale</span>
            </div>

            {itemsToPrint.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400 bg-white rounded border border-dashed border-slate-300">
                Select one or more fabrics to preview barcode stickers.
              </div>
            ) : (
              <div className="flex justify-center p-2 bg-slate-200/70 rounded border border-slate-300 overflow-x-auto">
                {/* Visual rendering of single tag using canonical preset ratio & real Code 128B */}
                {(() => {
                  const sampleFabric = itemsToPrint[0].fabric;
                  const barcodeValue = sampleFabric.barcode || sampleFabric.code;
                  const activeSpec = BARCODE_LABEL_PRESETS[preset] || BARCODE_LABEL_PRESETS.tag_50x25;
                  const previewScale = Math.min(3.8, 300 / activeSpec.widthMm);
                  const previewW = Math.round(activeSpec.widthMm * previewScale);
                  const previewH = Math.round(activeSpec.heightMm * previewScale);
                  const barcodePxH = Math.max(24, Math.round(activeSpec.barcodeHeightMm * previewScale));
                  const moduleScale =
                    storeSettings.industrialBarcodeSettings?.barcodeLineWidth === 'thin'
                      ? 1
                      : storeSettings.industrialBarcodeSettings?.barcodeLineWidth === 'thick'
                      ? 3
                      : 2;
                  return (
                    <div
                      className="bg-white border border-slate-400 shadow-md p-2 flex flex-col justify-between text-black select-none overflow-hidden"
                      style={{
                        width: `${previewW}px`,
                        minHeight: `${previewH}px`,
                      }}
                    >
                      {showStoreName && (
                        <div className="text-[9px] font-black uppercase text-center tracking-wide text-slate-800 truncate">
                          {storeSettings.barcodeCipher?.organizationNameInBarcode || storeSettings.businessName || ''}
                        </div>
                      )}

                      <div className="text-[11px] font-bold text-center text-slate-900 leading-tight truncate">
                        {sampleFabric.name}
                      </div>

                      {/* Real Scannable Code 128B Barcode */}
                      <div
                        className="my-1 flex items-center justify-center"
                        style={{ height: `${barcodePxH}px` }}
                        dangerouslySetInnerHTML={{
                          __html: generateBarcodeSvg(barcodeValue, 0, barcodePxH, showBarcodeNumber, moduleScale),
                        }}
                      />

                      <div className="flex items-center justify-between text-[9px] font-semibold text-slate-700">
                        <span className="font-mono font-bold">[{sampleFabric.code}]</span>
                        {canSeePriceCipher && showPriceCipher && (
                          <span
                            className="font-mono font-black text-[9px] bg-slate-900 text-amber-300 px-1 rounded tracking-wider shadow-xs"
                            title="Encoded Cost Code (Price Cipher)"
                          >
                            {encodePriceToCipher(sampleFabric.costPrice, storeSettings.barcodeCipher)}
                          </span>
                        )}
                        {showCategory && <span>{sampleFabric.category}</span>}
                        {showWidth && sampleFabric.widthInches && <span>{sampleFabric.widthInches}" W</span>}
                      </div>

                      {showMfdExp && (sampleFabric.mfdDate || sampleFabric.expiryDate) && (
                        <div className="flex items-center justify-between text-[8px] font-mono text-slate-800 mt-0.5">
                          <span>{sampleFabric.mfdDate ? `MFD:${sampleFabric.mfdDate}` : ''}</span>
                          <span className="font-bold">{sampleFabric.expiryDate ? `EXP:${sampleFabric.expiryDate}` : ''}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-between border-t border-slate-900 pt-1 mt-0.5 text-[10px]">
                        {showRollBatch ? (
                          <span className="text-[9px] font-mono text-slate-600 truncate">
                            Roll: {sampleFabric.rollId || 'STD'}
                          </span>
                        ) : (
                          <span className="text-[9px] text-slate-600 truncate">{sampleFabric.color}</span>
                        )}
                        {showPrice && (
                          <div className="flex items-center gap-1">
                            {((sampleFabric.discountValue !== undefined && sampleFabric.discountValue > 0) || Boolean(sampleFabric.isOfferItem && sampleFabric.offerDiscountPercent)) && (
                              <span className="text-[8px] font-black bg-slate-900 text-amber-300 px-1 py-0.2 rounded font-mono">
                                {sampleFabric.discountType === 'fixed' ? `-${getCurrencySymbol(storeSettings)}${sampleFabric.discountValue?.toFixed(0)}` : `-${sampleFabric.discountValue || sampleFabric.offerDiscountPercent}%`}
                              </span>
                            )}
                            <span className="font-extrabold text-slate-900">
                              {getCurrencySymbol(storeSettings)}{sampleFabric.retailPrice.toFixed(2)}/{sampleFabric.unit || 'm'}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="text-[10px] text-slate-500 flex items-start gap-1 pt-1">
              <Info className="w-3 h-3 text-slate-400 shrink-0 mt-0.5" />
              <span>
                Compatible with Zebra (ZPL/EPL), TSC, Citizen, Xprinter, Dymo 450/550, and all standard thermal barcode label printers.
              </span>
            </div>
          </div>
        </div>
      </div>

      {toastNotice && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 border animate-in fade-in slide-in-from-bottom-2 duration-150 ${
            toastNotice.type === 'warning'
              ? 'bg-amber-900 text-amber-100 border-amber-700'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          <Barcode className="w-5 h-5 text-indigo-400 shrink-0" />
          <div className="text-xs font-bold">{toastNotice.message}</div>
        </div>
      )}

      {/* Live Pre-Print Adjuster & Preview Modal */}
      <PrePrintAdjusterModal
        isOpen={showPrePrintModal}
        onClose={() => setShowPrePrintModal(false)}
        itemsToPrint={itemsToPrint}
        storeSettings={storeSettings}
        currentLocation={currentLocation}
        initialFocusTab={prePrintInitialTab}
        activePreset={preset}
        fieldToggles={{
          showPrice,
          showWidth,
          showColor,
          showCategory,
          showRollBatch,
          showHsnCode,
          showStoreName,
          showBarcodeNumber,
          showPriceCipher: canSeePriceCipher && showPriceCipher,
          showMfdExp,
        }}
        onUpdateQuantities={(newMap) => {
          setQuantities((prev) => ({ ...prev, ...newMap }));
        }}
        onPrintExecuted={(count) => {
          triggerNotice(`Dispatched ${count} barcode sticker${count > 1 ? 's' : ''} to printer spooler!`, 'success');
        }}
      />
    </div>
  );
};
