import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { BulkImageSettings } from '../../types';
import {
  Image as ImageIcon,
  Save,
  CheckCircle2,
  Sliders,
  Sparkles,
  HelpCircle,
  Play,
  RotateCcw,
  Check,
  Search,
  ArrowRight,
  Upload,
} from 'lucide-react';
import { findProductMatch, normalizeImageFilename } from '../../utils/imageMatchingEngine';
import { BulkImageManagerModal } from '../inventory/BulkImageManagerModal';
import { safeImageSrc } from '../../utils/imageUtils';

export const BulkImageSettingsTab: React.FC = () => {
  const { storeSettings, updateStoreSettings, fabrics } = useApp();

  const currentSettings: BulkImageSettings = storeSettings.bulkImageSettings || {
    defaultMatchRule: 'smart_cascade',
    overwriteExistingImages: false,
    normalizeSpecialChars: true,
    caseSensitive: false,
    autoCompressImages: true,
    maxImageDimension: 800,
    compressionQuality: 0.82,
    matchByPartialWords: true,
    allowDragDropFolder: true,
  };

  const [settings, setSettings] = useState<BulkImageSettings>(currentSettings);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [showUploaderModal, setShowUploaderModal] = useState(false);

  // Live sandbox test state
  const [testFilename, setTestFilename] = useState('Pure Mulberry Silk.jpg');

  const handleSave = () => {
    updateStoreSettings({
      bulkImageSettings: settings,
    });
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const handleResetDefaults = () => {
    const defaults: BulkImageSettings = {
      defaultMatchRule: 'smart_cascade',
      overwriteExistingImages: false,
      normalizeSpecialChars: true,
      caseSensitive: false,
      autoCompressImages: true,
      maxImageDimension: 800,
      compressionQuality: 0.82,
      matchByPartialWords: true,
      allowDragDropFolder: true,
    };
    setSettings(defaults);
    updateStoreSettings({ bulkImageSettings: defaults });
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2500);
  };

  // Live test match preview
  const liveMatchResult = findProductMatch(testFilename, fabrics, settings);
  const normalizedTestKey = normalizeImageFilename(testFilename, settings);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="p-4 sm:p-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-indigo-600 text-white rounded-xl shadow-xs">
            <ImageIcon className="w-6 h-6 text-indigo-100" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                Bulk Product Image Upload & Matching Engine
              </h2>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-bold uppercase">
                Zero-Tagging
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Upload multiple product photos together. Filenames are automatically matched to fabrics by Exact Name, SKU, or Barcode.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowUploaderModal(true)}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Launch Image Uploader</span>
          </button>

          <button
            type="button"
            onClick={handleSave}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Settings</span>
          </button>
        </div>
      </div>

      {/* Success Notification */}
      {saveSuccess && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Bulk Image Upload settings saved successfully.</span>
        </div>
      )}

      {/* Settings Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Rules & Options (7 cols) */}
        <div className="lg:col-span-7 space-y-5">
          {/* Card 1: Matching Rules */}
          <div className="p-4 sm:p-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Sliders className="w-4 h-4 text-indigo-500" />
              <span>Matching Algorithm & Resolution Strategy</span>
            </h3>

            {/* Default Match Rule */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Default Matching Priority
              </label>
              <select
                aria-label="Default Matching Priority"
                value={settings.defaultMatchRule}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    defaultMatchRule: e.target.value as any,
                  }))
                }
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="smart_cascade">
                  Smart Auto-Cascade (Exact Name → SKU Code → Barcode → Partial Words) [Recommended]
                </option>
                <option value="exact_name">Exact Product Name Only (Strict 1:1 match)</option>
                <option value="sku_code">Exact SKU / Product Code Only (e.g. SLK-01.jpg)</option>
                <option value="barcode">Exact Barcode Only (e.g. 890123456789.png)</option>
              </select>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Smart Auto-Cascade first checks the fabric title, then SKU/Roll ID, then barcode numbers.
              </p>
            </div>

            {/* Overwrite Existing Images */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.overwriteExistingImages}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      overwriteExistingImages: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Overwrite Existing Product Images
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-normal">
                    When unchecked, if a fabric already has a photo, it will be protected and preserved. Check to replace all matched product images.
                  </div>
                </div>
              </label>
            </div>

            {/* Filename Normalization */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Filename Normalization Rules
              </div>

              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.normalizeSpecialChars}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      normalizeSpecialChars: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Clean Hyphens, Underscores & Punctuation
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Converts <span className="font-mono">Pure_Silk-Saree_Blue.jpg</span> into{' '}
                    <span className="font-mono">Pure Silk Saree Blue</span> before matching.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={!settings.caseSensitive}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      caseSensitive: !e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Case-Insensitive Matching
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Treats <span className="font-mono">silk saree</span> the same as{' '}
                    <span className="font-mono">SILK SAREE</span> and{' '}
                    <span className="font-mono">Silk Saree</span>.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.matchByPartialWords}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      matchByPartialWords: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Enable Partial Keyword Substring Matching
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Finds high-confidence matches even if extra words or colors are included in the filename.
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* Card 2: Image Compression & Performance */}
          <div className="p-4 sm:p-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-500" />
              <span>Image Optimization & Client-Side Compression</span>
            </h3>

            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={settings.autoCompressImages}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    autoCompressImages: e.target.checked,
                  }))
                }
                className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
              />
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Auto-compress & resize images via HTML5 Canvas
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Resizes heavy 5MB–10MB camera photos down to optimized WebP/JPEG format so POS screens and website load instantly.
                </div>
              </div>
            </label>

            {settings.autoCompressImages && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Max Dimension (Width / Height)
                  </label>
                  <select
                    aria-label="Max Dimension"
                    value={settings.maxImageDimension}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        maxImageDimension: Number(e.target.value),
                      }))
                    }
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold"
                  >
                    <option value={600}>600px (Ultra Compact ~40KB)</option>
                    <option value={800}>800px (Balanced POS & Web ~70KB) [Recommended]</option>
                    <option value={1024}>1024px (High Detail ~120KB)</option>
                    <option value={1200}>1200px (HD Display ~180KB)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    WebP / JPEG Quality ({Math.round(settings.compressionQuality * 100)}%)
                  </label>
                  <input
                    type="range"
                    min="0.6"
                    max="0.95"
                    step="0.05"
                    value={settings.compressionQuality}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        compressionQuality: parseFloat(e.target.value),
                      }))
                    }
                    className="w-full accent-indigo-600"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>Smaller File (60%)</span>
                    <span>Crisp Detail (95%)</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Live Sandbox Match Tester & Guide (5 cols) */}
        <div className="lg:col-span-5 space-y-5">
          {/* Live Simulator */}
          <div className="p-4 sm:p-5 bg-indigo-50/50 dark:bg-indigo-950/20 rounded-xl border border-indigo-200 dark:border-indigo-800/60 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-900 dark:text-indigo-300 flex items-center gap-1.5">
                <Play className="w-3.5 h-3.5 text-indigo-600 fill-indigo-600" />
                Live Matching Simulator
              </h3>
              <span className="text-[10px] font-mono bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-800 font-bold">
                Interactive Test
              </span>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-400">
              Type any test image filename below to see how the engine resolves it against your active catalog of {fabrics.length} fabrics.
            </p>

            {/* Input box */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Test Image Filename:
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={testFilename}
                  onChange={(e) => setTestFilename(e.target.value)}
                  placeholder="e.g. Pure Mulberry Silk.jpg"
                  className="w-full p-2.5 bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 rounded-lg text-xs font-mono font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="text-[10px] text-indigo-700 dark:text-indigo-300 pt-0.5">
                Normalized Key: <span className="font-mono font-bold">"{normalizedTestKey}"</span>
              </div>
            </div>

            {/* Live Result Card */}
            <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                Resolution Status
              </div>

              {liveMatchResult.matchedFabric ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        liveMatchResult.matchType === 'exact_name'
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                          : liveMatchResult.matchType === 'sku_code'
                          ? 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                          : liveMatchResult.matchType === 'barcode'
                          ? 'bg-blue-100 text-blue-800 border border-blue-300'
                          : 'bg-amber-100 text-amber-800 border border-amber-300'
                      }`}
                    >
                      {liveMatchResult.matchType.replace('_', ' ')} ({liveMatchResult.confidence}% confidence)
                    </span>

                    <span className="text-[10px] text-emerald-600 font-bold flex items-center gap-1">
                      <Check className="w-3 h-3" /> Matched
                    </span>
                  </div>

                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-3">
                    <div className="w-10 h-10 rounded bg-slate-200 dark:bg-slate-700 shrink-0 overflow-hidden border border-slate-300 dark:border-slate-600 flex items-center justify-center">
                      {safeImageSrc(liveMatchResult.matchedFabric.featuredImage) ? (
                        <img
                          src={safeImageSrc(liveMatchResult.matchedFabric.featuredImage)}
                          alt="Current"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-[9px] text-slate-400 font-bold">No Pic</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {liveMatchResult.matchedFabric.name}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                        Code: {liveMatchResult.matchedFabric.code} • Barcode: {liveMatchResult.matchedFabric.barcode}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-800 dark:text-rose-300 text-xs">
                  No fabric matched "{testFilename}". In the uploader, unmatched items can be selected manually from a dropdown.
                </div>
              )}
            </div>

            {/* Quick Test Samples */}
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Quick Test Samples from Inventory:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {fabrics.slice(0, 4).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTestFilename(`${f.name}.jpg`)}
                    className="px-2 py-1 bg-white dark:bg-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded text-[11px] font-medium transition-colors cursor-pointer truncate max-w-[200px]"
                  >
                    {f.name}.jpg
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Guide Card */}
          <div className="p-4 sm:p-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <HelpCircle className="w-3.5 h-3.5 text-indigo-500" />
              <span>Best Practices for Bulk Photo Uploads</span>
            </h4>
            <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-2 list-disc list-inside leading-relaxed">
              <li>
                <strong>Option A (Product Name):</strong> Name your photos with the fabric title, e.g.{' '}
                <span className="font-mono text-indigo-600 dark:text-indigo-400 font-semibold">
                  Pure Mulberry Silk.jpg
                </span>
                .
              </li>
              <li>
                <strong>Option B (SKU / Code):</strong> Name photos with your product code, e.g.{' '}
                <span className="font-mono text-indigo-600 dark:text-indigo-400 font-semibold">
                  SLK-KAN-01.png
                </span>
                .
              </li>
              <li>
                <strong>Option C (Barcode Scan):</strong> Name photos with barcode numbers, e.g.{' '}
                <span className="font-mono text-indigo-600 dark:text-indigo-400 font-semibold">
                  890123456789.jpg
                </span>
                .
              </li>
              <li>
                <strong>Folder Drag & Drop:</strong> You can select or drop an entire folder of photos at once.
              </li>
            </ul>

            <div className="pt-2">
              <button
                type="button"
                onClick={handleResetDefaults}
                className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center gap-1 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Engine to Recommended Defaults</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bulk Image Manager Modal */}
      <BulkImageManagerModal
        isOpen={showUploaderModal}
        onClose={() => setShowUploaderModal(false)}
      />
    </div>
  );
};
